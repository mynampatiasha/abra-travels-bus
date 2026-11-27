import { Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Schema, Types } from 'mongoose';
import { AppConfigService } from '../../config/app-config.service';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { COUPON_MODEL, type CouponRow, type CouponView, CouponsService } from './coupons.service';

export const WELCOME_OFFER_MODEL = 'WelcomeOfferSetting';
const SETTING_KEY = 'welcome_offer';
/** Deterministic id for the singleton welcome offer configuration audit entity. */
const SETTING_AUDIT_ENTITY_ID = new Types.ObjectId('000000000000000000000001');

export interface WelcomeOfferSettingRow {
  key: string;
  couponId: Types.ObjectId | null;
  updatedAt?: Date;
}

export const welcomeOfferSettingSchema = new Schema<WelcomeOfferSettingRow>(
  {
    key: { type: String, required: true, unique: true },
    couponId: { type: Schema.Types.ObjectId, default: null },
  },
  { collection: 'welcome_offer_settings', timestamps: { createdAt: false, updatedAt: true }, versionKey: false },
);

export interface WelcomeOfferAdminView {
  couponId: string | null;
  coupon: CouponView | null;
  isActive: boolean;
}

export interface WelcomeOfferPublicView {
  couponId: string;
  code: string;
  title: string;
  description: string;
  offerText: string;
  discountType: 'PERCENT' | 'FLAT';
  value: number;
  maxDiscountPaise: number | null;
  minBookingPaise: number;
  newUsersOnly: boolean;
  validTill: string;
}

function rupeesText(paise: number): string {
  return `₹${paise % 100 === 0 ? paise / 100 : (paise / 100).toFixed(2)}`;
}

/** Human-friendly offer phrase shown on banners and WhatsApp welcome messages. */
export function formatWelcomeOfferText(
  coupon: Pick<CouponRow, 'discountType' | 'value' | 'maxDiscountPaise'>,
): string {
  if (coupon.discountType === 'PERCENT') {
    return coupon.maxDiscountPaise
      ? `${coupon.value}% off (up to ${rupeesText(coupon.maxDiscountPaise)})`
      : `${coupon.value}% off`;
  }
  return `Flat ${rupeesText(coupon.value)} off`;
}

export function isCouponCurrentlyActive(coupon: CouponRow, now = new Date()): boolean {
  if (coupon.status !== 'ACTIVE') return false;
  if (coupon.startsAt > now || coupon.endsAt <= now) return false;
  if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) return false;
  return true;
}

/**
 * Admin-selected welcome offer coupon (shown on login screen & home banner, and sent once by
 * WhatsApp on a customer's first sign-up).
 */
@Injectable()
export class WelcomeOfferService {
  constructor(
    @InjectModel(WELCOME_OFFER_MODEL) private readonly settings: Model<WelcomeOfferSettingRow>,
    @InjectModel(COUPON_MODEL) private readonly coupons: Model<CouponRow>,
    private readonly couponsService: CouponsService,
    private readonly changes: AuditedChangeRunner,
    @Optional() private readonly config?: AppConfigService,
  ) {}

  async getAdmin(): Promise<WelcomeOfferAdminView> {
    const setting = await this.settings
      .findOne({ key: SETTING_KEY })
      .lean<WelcomeOfferSettingRow & { _id: Types.ObjectId }>()
      .exec();
    if (!setting?.couponId) {
      return { couponId: null, coupon: null, isActive: false };
    }
    const row = await this.coupons
      .findById(setting.couponId)
      .lean<CouponRow & { _id: Types.ObjectId }>()
      .exec();
    if (!row) {
      return { couponId: null, coupon: null, isActive: false };
    }
    const coupon: CouponView = {
      id: row._id.toHexString(),
      code: row.code,
      title: row.title,
      description: row.description ?? '',
      discountType: row.discountType,
      value: row.value,
      maxDiscountPaise: row.maxDiscountPaise ?? null,
      minBookingPaise: row.minBookingPaise,
      usageLimit: row.usageLimit,
      perCustomerLimit: row.perCustomerLimit,
      usedCount: row.usedCount,
      fundedBy: row.fundedBy,
      newUsersOnly: row.restrictions.newUsersOnly,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
      status: row.status,
    };
    return {
      couponId: row._id.toHexString(),
      coupon,
      isActive: isCouponCurrentlyActive(row),
    };
  }

  async setAdmin(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    couponId: string | null,
    reason?: string,
  ): Promise<WelcomeOfferAdminView> {
    let targetId: Types.ObjectId | null = null;
    let targetCode: string | null = null;
    if (couponId !== null) {
      if (!Types.ObjectId.isValid(couponId)) {
        throw new ApiException('VALIDATION_FAILED', 'Invalid coupon id.');
      }
      const coupon = await this.coupons
        .findById(new Types.ObjectId(couponId))
        .lean<CouponRow & { _id: Types.ObjectId }>()
        .exec();
      if (!coupon) {
        throw new ApiException('RESOURCE_NOT_FOUND', 'Coupon not found.');
      }
      targetId = coupon._id;
      targetCode = coupon.code;
    }

    const prev = await this.getAdmin();
    await this.changes.run({
      actor,
      client,
      action: 'welcome-offer.changed',
      entityType: 'welcome-offer',
      before: {
        couponId: prev.couponId,
        code: prev.coupon?.code ?? null,
      },
      ...(reason ? { reason } : {}),
      apply: async (session) => {
        const doc = await this.settings
          .findOneAndUpdate(
            { key: SETTING_KEY },
            { $set: { key: SETTING_KEY, couponId: targetId } },
            { upsert: true, returnDocument: 'after', session },
          )
          .lean<{ _id: Types.ObjectId }>()
          .exec();
        return { _id: doc?._id ?? SETTING_AUDIT_ENTITY_ID };
      },
      describe: () => ({
        couponId: targetId?.toHexString() ?? null,
        code: targetCode,
      }),
    });

    return this.getAdmin();
  }

  /** Returns the welcome offer only when configured AND its coupon is currently active. */
  async activeOffer(now = new Date()): Promise<WelcomeOfferPublicView | null> {
    const setting = await this.settings
      .findOne({ key: SETTING_KEY })
      .lean<WelcomeOfferSettingRow>()
      .exec();
    if (!setting?.couponId) return null;
    const row = await this.coupons
      .findById(setting.couponId)
      .lean<CouponRow & { _id: Types.ObjectId }>()
      .exec();
    if (!row || !isCouponCurrentlyActive(row, now)) return null;

    const offerText = formatWelcomeOfferText(row);
    return {
      couponId: row._id.toHexString(),
      code: row.code,
      title: row.title,
      description: row.description ? `${offerText}. ${row.description}` : offerText,
      offerText,
      discountType: row.discountType,
      value: row.value,
      maxDiscountPaise: row.maxDiscountPaise ?? null,
      minBookingPaise: row.minBookingPaise,
      newUsersOnly: row.restrictions.newUsersOnly,
      validTill: row.endsAt.toISOString(),
    };
  }

  /** Event payload for `customer.signed-up`, or null if no active welcome offer exists. */
  async signupPayloadFor(
    customerId: string,
    contactName: string,
    contactPhone: string,
    now = new Date(),
  ): Promise<Record<string, unknown> | null> {
    if (!contactPhone.trim()) return null;
    const offer = await this.activeOffer(now);
    if (!offer) return null;
    const link = this.config?.get('CLIENT_PORTAL_URL') || 'https://abratravels.com';
    // Use public website/app booking link cleanly rather than portal URL when localhost
    const bookingLink = link.includes('localhost:5000') ? 'https://abratravels.com' : link;
    return {
      customerId,
      contactName: contactName.trim() || 'Traveller',
      contactPhone: contactPhone.trim(),
      offer: offer.offerText,
      code: offer.code,
      link: bookingLink,
      couponId: offer.couponId,
    };
  }
}
