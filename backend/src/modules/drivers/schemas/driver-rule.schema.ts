import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, Types } from 'mongoose';
import { type RuleItem, type ReportType, DEFAULT_PRE_ITEMS, DEFAULT_END_ITEMS, DEFAULT_REPORTS } from './rule-item.types';

export type DriverRuleDocument = HydratedDocument<DriverRule>;
export const DRIVER_RULE_MODEL = 'DriverRule';

@Schema({ collection: 'driverRules', timestamps: true })
export class DriverRule {
  _id: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true, unique: true, index: true })
  operatorId: Types.ObjectId;

  @Prop({ type: Array, default: () => DEFAULT_PRE_ITEMS })
  pre: RuleItem[];

  @Prop({ type: Array, default: () => DEFAULT_END_ITEMS })
  end: RuleItem[];

  @Prop({ type: Array, default: () => DEFAULT_REPORTS })
  reports: ReportType[];

  @Prop({ type: Date, default: () => new Date() })
  updated: Date;
}

export const driverRuleSchema = SchemaFactory.createForClass(DriverRule);
driverRuleSchema.index({ operatorId: 1 }, { unique: true });
