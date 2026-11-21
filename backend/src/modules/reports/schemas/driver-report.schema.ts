import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, Types } from 'mongoose';

export type DriverReportStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'RETURNED';

export interface DriverReportTotals {
  trips: number;
  done: number;
  km: number;
  hours: number;
  pax: number;
  bookings: number;
  noshow: number;
  delays: number;
  delayMin: number;
  onTime: number | null;
  sos: number;
  warn: number;
}

export interface DriverReportSnapshot {
  kind: 'DAILY' | 'WEEKLY';
  period: string;
  driver: string;
  at: string;
  trips: any[];
  totals: DriverReportTotals;
  days?: Array<{
    date: string;
    trips: number;
    km: number;
    pax: number;
    delays: number;
  }> | null;
}

export type DriverReportDocument = HydratedDocument<DriverReport>;
export const DRIVER_REPORT_MODEL = 'DriverReport';

@Schema({ collection: 'driverReports', timestamps: true })
export class DriverReport {
  _id: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true })
  operatorId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true })
  driverId: Types.ObjectId;

  @Prop({ type: String, required: true })
  driver: string;

  @Prop({ type: String, required: true, index: true })
  typeId: string;

  @Prop({ type: String, required: true })
  typeName: string;

  @Prop({ type: String, required: true, index: true })
  period: string;

  @Prop({
    type: String,
    enum: ['DRAFT', 'SUBMITTED', 'APPROVED', 'RETURNED'],
    required: true,
    default: 'DRAFT',
    index: true,
  })
  status: DriverReportStatus;

  @Prop({ type: Object, default: () => ({}) })
  answers: Record<string, any>;

  @Prop({ type: Object, default: () => ({}) })
  files: Record<string, string[]>;

  @Prop({ type: Object, default: null })
  snapshot?: DriverReportSnapshot | null;

  @Prop({ type: Date })
  dueAt?: Date;

  @Prop({ type: Date })
  submittedAt?: Date;

  @Prop({ type: Boolean, default: false })
  late?: boolean;

  @Prop({ type: String })
  reviewedBy?: string;

  @Prop({ type: Date })
  reviewedAt?: Date;

  @Prop({ type: String })
  reviewComment?: string;
}

export const driverReportSchema = SchemaFactory.createForClass(DriverReport);
driverReportSchema.index({ operatorId: 1, driverId: 1, typeId: 1, period: 1 });
driverReportSchema.index({ operatorId: 1, status: 1 });
driverReportSchema.index({ driverId: 1, status: 1 });
