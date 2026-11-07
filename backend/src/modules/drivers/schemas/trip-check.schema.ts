import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, Types } from 'mongoose';
import { type RuleLevel } from './rule-item.types';

export type TripCheckResult = 'PASSED' | 'WARNINGS' | 'OVERRIDDEN';
export type TripCheckKind = 'PRE' | 'END';

export interface TripCheckItemValue {
  id: string;
  label: string;
  value: any;
  state: 'PASS' | 'FAIL';
  level: RuleLevel;
  files?: string[];
}

export interface TripCheckOverride {
  reason: string;
  files?: string[];
}

export type TripCheckDocument = HydratedDocument<TripCheck>;
export const TRIP_CHECK_MODEL = 'TripCheck';

@Schema({ collection: 'tripChecks', timestamps: true })
export class TripCheck {
  _id: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true })
  tripId: Types.ObjectId;

  @Prop({ type: String })
  tripCode?: string;

  @Prop({ type: Types.ObjectId, required: true, index: true })
  operatorId: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, index: true })
  driverId: Types.ObjectId;

  @Prop({ type: String, required: true })
  driver: string;

  @Prop({ type: String, required: true })
  route: string;

  @Prop({ type: String, enum: ['PRE', 'END'], required: true, index: true })
  kind: TripCheckKind;

  @Prop({ type: Date, required: true, default: () => new Date() })
  at: Date;

  @Prop({ type: Number })
  odometer?: number;

  @Prop({ type: String, enum: ['PASSED', 'WARNINGS', 'OVERRIDDEN'], required: true })
  result: TripCheckResult;

  @Prop({ type: Array, default: () => [] })
  items: TripCheckItemValue[];

  @Prop({ type: [String], default: () => [] })
  warnings: string[];

  @Prop({ type: Object, default: null })
  override?: TripCheckOverride | null;
}

export const tripCheckSchema = SchemaFactory.createForClass(TripCheck);
tripCheckSchema.index({ tripId: 1, kind: 1 });
tripCheckSchema.index({ operatorId: 1, at: -1 });
tripCheckSchema.index({ driverId: 1, at: -1 });
