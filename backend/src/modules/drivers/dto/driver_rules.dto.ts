import { z } from 'zod';
import { createZodDto } from '../../../common/pipes/zod-dto.factory';

export const RuleItemSchema = z.object({
  kind: z.enum(['pre', 'end']).default('pre'),
  label: z.string().min(1, 'Item label is required'),
  type: z.enum(['auto', 'yesno', 'choice', 'number']).default('yesno'),
  opts: z.array(z.string()).optional().default([]),
  bad: z.string().optional().default('No'),
  level: z.enum(['BLOCK', 'WARN']).default('BLOCK'),
  photo: z.boolean().optional().default(false),
  scope: z.enum(['ALL', 'LONG', 'SLEEPER', 'SEATER']).default('ALL'),
  locked: z.boolean().optional().default(false),
});
export class CreateRuleItemDto extends createZodDto(RuleItemSchema) {}

export const UpdateRuleItemSchema = z.object({
  label: z.string().min(1).optional(),
  type: z.enum(['auto', 'yesno', 'choice', 'number']).optional(),
  opts: z.array(z.string()).optional(),
  bad: z.string().optional(),
  level: z.enum(['BLOCK', 'WARN']).optional(),
  photo: z.boolean().optional(),
  scope: z.enum(['ALL', 'LONG', 'SLEEPER', 'SEATER']).optional(),
  locked: z.boolean().optional(),
  active: z.boolean().optional(),
});
export class UpdateRuleItemDto extends createZodDto(UpdateRuleItemSchema) {}

export const ReorderItemsSchema = z.object({
  kind: z.enum(['pre', 'end']).default('pre'),
  itemIds: z.array(z.string()),
});
export class ReorderItemsDto extends createZodDto(ReorderItemsSchema) {}

export const CreateReportTypeSchema = z.object({
  name: z.string().min(1, 'Report name is required'),
  freq: z.enum(['DAILY', 'WEEKLY', 'EVENT']).default('EVENT'),
  dueTime: z.string().optional().default(''),
  dueDay: z.string().optional().default(''),
  active: z.boolean().optional().default(true),
});
export class CreateReportTypeDto extends createZodDto(CreateReportTypeSchema) {}

export const UpdateReportTypeSchema = z.object({
  name: z.string().min(1).optional(),
  freq: z.enum(['DAILY', 'WEEKLY', 'EVENT']).optional(),
  dueTime: z.string().optional(),
  dueDay: z.string().optional(),
  active: z.boolean().optional(),
});
export class UpdateReportTypeDto extends createZodDto(UpdateReportTypeSchema) {}

export const AddQuestionSchema = z.object({
  label: z.string().min(1, 'Question label is required'),
  type: z.enum(['text', 'number', 'yesno', 'choice', 'photo', 'file', 'auto']).default('text'),
  required: z.boolean().optional().default(false),
  opts: z.array(z.string()).optional().default([]),
});
export class AddQuestionDto extends createZodDto(AddQuestionSchema) {}

export const ReorderQuestionsSchema = z.object({
  questionIds: z.array(z.string()),
});
export class ReorderQuestionsDto extends createZodDto(ReorderQuestionsSchema) {}

export const SubmitChecklistSchema = z.object({
  odometer: z.number().optional(),
  items: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      value: z.any(),
      files: z.array(z.string()).optional(),
    }),
  ),
  override: z
    .object({
      reason: z.string().min(1),
      files: z.array(z.string()).optional(),
    })
    .optional(),
});
export class SubmitChecklistDto extends createZodDto(SubmitChecklistSchema) {}

export const RemindDriverReportSchema = z.object({
  driverId: z.string().min(1),
  driverName: z.string().optional(),
  reportType: z.string().min(1),
  period: z.string().min(1),
});
export class RemindDriverReportDto extends createZodDto(RemindDriverReportSchema) {}

export const RemindOperatorReportSchema = z.object({
  operatorId: z.string().min(1),
  driverName: z.string().min(1),
  reportType: z.string().min(1),
  period: z.string().min(1),
});
export class RemindOperatorReportDto extends createZodDto(RemindOperatorReportSchema) {}

export const ReviewReportSchema = z.object({
  comment: z.string().optional().default(''),
});
export class ReviewReportDto extends createZodDto(ReviewReportSchema) {}

export const ReturnReportSchema = z.object({
  comment: z.string().min(1, 'Reason for returning the report is required'),
});
export class ReturnReportDto extends createZodDto(ReturnReportSchema) {}

export const SubmitReportSchema = z.object({
  typeId: z.string().min(1),
  period: z.string().min(1),
  answers: z.record(z.string(), z.any()).default({}),
  files: z.record(z.string(), z.array(z.string())).default({}),
  submit: z.boolean().default(true),
});
export class SubmitReportDto extends createZodDto(SubmitReportSchema) {}
