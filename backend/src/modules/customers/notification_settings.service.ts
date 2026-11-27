import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, type Types } from 'mongoose';
import { settingsFrom, type NotificationSettings } from './notification_settings';
import { CUSTOMER_MODEL, type Customer } from './schemas/customer.schema';

/**
 * What customers want to be told. Read by the event router before it sends: a person who has no
 * customer profile (staff, drivers) is not in the answer and is told everything.
 */
@Injectable()
export class CustomerPreferenceService {
  constructor(@InjectModel(CUSTOMER_MODEL) private readonly customers: Model<Customer>) {}

  /** Settings by user id (hex), for the customers among `userIds`. */
  async forUsers(userIds: readonly Types.ObjectId[]): Promise<Map<string, NotificationSettings>> {
    const result = new Map<string, NotificationSettings>();
    if (userIds.length === 0) return result;
    const found = await this.customers
      .find({ userId: { $in: [...userIds] } }, { userId: 1, notificationSettings: 1 })
      .lean<Array<{ userId: Types.ObjectId; notificationSettings?: unknown }>>()
      .exec();
    for (const customer of found) {
      result.set(customer.userId.toHexString(), settingsFrom(customer.notificationSettings));
    }
    return result;
  }

  async forUser(userId: Types.ObjectId): Promise<NotificationSettings> {
    return (await this.forUsers([userId])).get(userId.toHexString()) ?? settingsFrom(null);
  }

  /**
   * True when the customer explicitly opted out of WhatsApp notifications or offers.
   * Used for the one-time welcome offer message on first sign-up (since a brand-new user
   * hasn't opened settings yet, default null settings do not count as an explicit opt-out).
   */
  async claimWelcomeOfferSend(userId: Types.ObjectId): Promise<boolean> {
    const customer = await this.customers
      .findOne({ userId }, { notificationPreferences: 1, notificationSettings: 1, welcomeOfferSentAt: 1 })
      .lean<{
        notificationPreferences?: { whatsapp?: boolean };
        notificationSettings?: { offers?: { whatsapp?: boolean } } | null;
        welcomeOfferSentAt?: Date | null;
      }>()
      .exec();
    if (!customer || customer.welcomeOfferSentAt) return false;
    if (customer.notificationPreferences?.whatsapp === false) return false;
    if (customer.notificationSettings?.offers?.whatsapp === false) return false;
    const claimed = await this.customers
      .updateOne(
        { userId, $or: [{ welcomeOfferSentAt: null }, { welcomeOfferSentAt: { $exists: false } }] },
        { $set: { welcomeOfferSentAt: new Date() } },
      )
      .exec();
    return claimed.modifiedCount > 0;
  }

  /** Saves the whole set of choices; creates the profile if the customer has none yet. */
  async save(userId: Types.ObjectId, settings: NotificationSettings): Promise<void> {
    await this.customers
      .updateOne(
        { userId },
        {
          $set: { notificationSettings: settings },
          $setOnInsert: { marketingConsent: { granted: false, at: new Date() } },
        },
        { upsert: true },
      )
      .exec();
  }
}
