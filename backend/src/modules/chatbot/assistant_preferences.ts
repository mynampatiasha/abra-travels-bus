import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Schema, Types } from 'mongoose';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';

/*
 * The person's own assistant settings, kept on the server so they follow the person to every
 * phone, browser and app they sign in with. Today one setting: "Speak replies" (read the answers
 * aloud). Never shared, never shown to anyone else; nothing about the conversation is kept here.
 */

export const ASSISTANT_PREFERENCE_MODEL = 'AssistantPreference';

export interface AssistantPreference {
  userId: Types.ObjectId;
  speakReplies?: boolean;
  updatedAt?: Date;
}

export const assistantPreferenceSchema = new Schema<AssistantPreference>(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    speakReplies: { type: Boolean },
  },
  {
    collection: 'assistant_preferences',
    timestamps: { createdAt: false, updatedAt: true },
    versionKey: false,
  },
);
assistantPreferenceSchema.index({ userId: 1 }, { unique: true });

export interface AssistantPreferencesView {
  /** Null until the person chose: the app then uses its own default (on in the driver app). */
  speakReplies: boolean | null;
}

@Injectable()
export class AssistantPreferencesService {
  constructor(
    @InjectModel(ASSISTANT_PREFERENCE_MODEL)
    private readonly preferences: Model<AssistantPreference>,
  ) {}

  async get(actor: AuthenticatedUserActor): Promise<AssistantPreferencesView> {
    const row = await this.preferences
      .findOne({ userId: new Types.ObjectId(actor.userId) })
      .lean<AssistantPreference>()
      .exec();
    return { speakReplies: typeof row?.speakReplies === 'boolean' ? row.speakReplies : null };
  }

  async save(
    actor: AuthenticatedUserActor,
    input: { speakReplies: boolean },
  ): Promise<AssistantPreferencesView> {
    const userId = new Types.ObjectId(actor.userId);
    await this.preferences
      .updateOne(
        { userId },
        { $set: { speakReplies: input.speakReplies }, $setOnInsert: { userId } },
        { upsert: true },
      )
      .exec();
    return this.get(actor);
  }
}
