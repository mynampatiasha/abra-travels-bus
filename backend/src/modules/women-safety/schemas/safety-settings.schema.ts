import { Schema, type Types } from 'mongoose';

export const SAFETY_SETTINGS_MODEL = 'SafetySettings';

export interface SafetyTeamMember {
  id: string;
  name: string;
  phone: string;
  role: string;
  email?: string;
  active: boolean;
}

export interface SafetySettings {
  key: string; // single document key: 'global_safety_settings'
  acknowledgeWithinMinutes: number;
  escalateAfterMinutes: number;
  policeNumber: string;
  ambulanceNumber: string;
  safetyHelpline: string;
  autoAlertPoliceOnSos: boolean;
  safetyTeam: SafetyTeamMember[];
  updatedBy?: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}

export const safetySettingsSchema = new Schema<SafetySettings>(
  {
    key: { type: String, required: true, unique: true, default: 'global_safety_settings' },
    acknowledgeWithinMinutes: { type: Number, default: 2 },
    escalateAfterMinutes: { type: Number, default: 5 },
    policeNumber: { type: String, default: '112' },
    ambulanceNumber: { type: String, default: '108' },
    safetyHelpline: { type: String, default: '1800-200-2272' },
    autoAlertPoliceOnSos: { type: Boolean, default: false },
    safetyTeam: [
      {
        id: { type: String, required: true },
        name: { type: String, required: true },
        phone: { type: String, required: true },
        role: { type: String, required: true },
        email: { type: String },
        active: { type: Boolean, default: true },
      },
    ],
    updatedBy: { type: Schema.Types.ObjectId },
  },
  { collection: 'safety_settings', timestamps: true, versionKey: false },
);
