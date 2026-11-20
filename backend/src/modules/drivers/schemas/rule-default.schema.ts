import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, Types } from 'mongoose';
import { type RuleItem, type ReportType, DEFAULT_PRE_ITEMS, DEFAULT_END_ITEMS, DEFAULT_REPORTS } from './rule-item.types';

export type RuleDefaultDocument = HydratedDocument<RuleDefault>;
export const RULE_DEFAULT_MODEL = 'RuleDefault';

@Schema({ collection: 'ruleDefaults', timestamps: true })
export class RuleDefault {
  _id: Types.ObjectId;

  @Prop({ type: Array, default: () => DEFAULT_PRE_ITEMS })
  pre: RuleItem[];

  @Prop({ type: Array, default: () => DEFAULT_END_ITEMS })
  end: RuleItem[];

  @Prop({ type: Array, default: () => DEFAULT_REPORTS })
  reports: ReportType[];

  @Prop({ type: Date, default: () => new Date() })
  updated: Date;
}

export const ruleDefaultSchema = SchemaFactory.createForClass(RuleDefault);
