import { Schema, type Types } from 'mongoose';
import { softDeletePlugin } from '../../../database/soft-delete.plugin';

export const INCIDENT_MODEL = 'Incident';

export type IncidentCategory =
  | 'HARASSMENT'
  | 'THEFT'
  | 'RUDE_STAFF'
  | 'RECKLESS_DRIVING'
  | 'BREAKDOWN'
  | 'ACCIDENT'
  | 'OTHER';

export type IncidentSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type IncidentStatus = 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | 'CLOSED';
export type IncidentReporterType = 'CUSTOMER' | 'DRIVER' | 'STAFF';

export interface Incident {
  incidentNumber: string;
  tripId?: Types.ObjectId;
  bookingId?: Types.ObjectId;
  operatorId?: Types.ObjectId;
  busRegistration?: string;
  reporterType: IncidentReporterType;
  reporterId?: Types.ObjectId;
  reporterName: string;
  reporterPhone: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  status: IncidentStatus;
  title: string;
  description: string;
  proofFileIds?: string[];
  resolutionNotes?: string;
  resolvedAt?: Date;
  resolvedBy?: Types.ObjectId;
  resolvedByName?: string;
  createdAt?: Date;
  updatedAt?: Date;
  isDeleted?: boolean;
}

export const incidentSchema = new Schema<Incident>(
  {
    incidentNumber: { type: String, required: true, unique: true, index: true },
    tripId: { type: Schema.Types.ObjectId, index: true },
    bookingId: { type: Schema.Types.ObjectId, index: true },
    operatorId: { type: Schema.Types.ObjectId, index: true },
    busRegistration: { type: String },
    reporterType: { type: String, enum: ['CUSTOMER', 'DRIVER', 'STAFF'], required: true },
    reporterId: { type: Schema.Types.ObjectId, index: true },
    reporterName: { type: String, required: true },
    reporterPhone: { type: String, required: true },
    category: {
      type: String,
      enum: ['HARASSMENT', 'THEFT', 'RUDE_STAFF', 'RECKLESS_DRIVING', 'BREAKDOWN', 'ACCIDENT', 'OTHER'],
      required: true,
    },
    severity: {
      type: String,
      enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
      default: 'MEDIUM',
    },
    status: {
      type: String,
      enum: ['OPEN', 'INVESTIGATING', 'RESOLVED', 'CLOSED'],
      default: 'OPEN',
      index: true,
    },
    title: { type: String, required: true },
    description: { type: String, required: true },
    proofFileIds: [{ type: String }],
    resolutionNotes: { type: String },
    resolvedAt: { type: Date },
    resolvedBy: { type: Schema.Types.ObjectId },
    resolvedByName: { type: String },
  },
  { collection: 'incidents', timestamps: true, versionKey: false },
);

incidentSchema.plugin(softDeletePlugin);
