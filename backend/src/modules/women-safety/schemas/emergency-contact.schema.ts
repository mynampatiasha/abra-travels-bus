import { Schema, type Types } from 'mongoose';

export const EMERGENCY_CONTACT_MODEL = 'EmergencyContact';

export interface EmergencyContact {
  customerId: Types.ObjectId;
  name: string;
  phone: string;
  relationship: string;
  isPrimary?: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export const emergencyContactSchema = new Schema<EmergencyContact>(
  {
    customerId: { type: Schema.Types.ObjectId, required: true, index: true },
    name: { type: String, required: true },
    phone: { type: String, required: true },
    relationship: { type: String, required: true },
    isPrimary: { type: Boolean, default: false },
  },
  { collection: 'emergency_contacts', timestamps: true, versionKey: false },
);

emergencyContactSchema.index({ customerId: 1, phone: 1 }, { unique: true });
