import { Controller, Get, Injectable, Query, UseGuards } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Model } from 'mongoose';
import { z } from 'zod';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { PlatformStaffOnlyGuard } from '../settlements/settlements_platform_only.guard';
import { ASSISTANT_TURN_MODEL, type AssistantTurn } from './assistant_chat.service';

/*
 * Quality of the assistant for Abra staff, counted from `assistant_turns` (facts only, never the
 * text of a conversation): questions per app, answers that failed, how long answers took, tokens
 * used, thumbs up and down, and the tools used most.
 */

export const APP_OF_USER_TYPE: Readonly<Record<string, string>> = {
  STAFF: 'admin',
  OPERATOR_STAFF: 'client portal',
  CUSTOMER: 'customer',
  DRIVER: 'driver',
};

export interface AssistantInsightsView {
  days: number;
  from: string;
  questions: number;
  failed: number;
  /** Failed answers in percent of all, whole number. */
  errorRatePercent: number;
  averageMs: number;
  slowestMs: number;
  promptTokens: number;
  completionTokens: number;
  streamed: number;
  thumbsUp: number;
  thumbsDown: number;
  /** Thumbs up in percent of all thumbs, null when nobody rated. */
  thumbsUpPercent: number | null;
  perApp: Array<{ app: string; questions: number; failed: number }>;
  topTools: Array<{ tool: string; uses: number }>;
  latestFailures: Array<{ at: string; app: string; error: string }>;
}

export class InsightsQueryDto extends createZodDto(
  z.object({ days: z.coerce.number().int().min(1).max(90).default(7) }),
) {}

@Injectable()
export class AssistantInsightsService {
  constructor(@InjectModel(ASSISTANT_TURN_MODEL) private readonly turns: Model<AssistantTurn>) {}

  async insights(days: number, now = new Date()): Promise<AssistantInsightsView> {
    const from = new Date(now.getTime() - days * 86_400_000);
    const match = { createdAt: { $gte: from, $lte: now } };
    const [totals, apps, tools, failures] = await Promise.all([
      this.turns.aggregate<{
        questions: number;
        failed: number;
        averageMs: number;
        slowestMs: number;
        promptTokens: number;
        completionTokens: number;
        streamed: number;
        up: number;
        down: number;
      }>([
        { $match: match },
        {
          $group: {
            _id: null,
            questions: { $sum: 1 },
            failed: { $sum: { $cond: [{ $eq: ['$status', 'ERROR'] }, 1, 0] } },
            averageMs: { $avg: '$durationMs' },
            slowestMs: { $max: '$durationMs' },
            promptTokens: { $sum: { $ifNull: ['$promptTokens', 0] } },
            completionTokens: { $sum: { $ifNull: ['$completionTokens', 0] } },
            streamed: { $sum: { $cond: [{ $eq: ['$streamed', true] }, 1, 0] } },
            up: { $sum: { $cond: [{ $eq: ['$feedback', 'UP'] }, 1, 0] } },
            down: { $sum: { $cond: [{ $eq: ['$feedback', 'DOWN'] }, 1, 0] } },
          },
        },
      ]),
      this.turns.aggregate<{ _id: string; questions: number; failed: number }>([
        { $match: match },
        {
          $group: {
            _id: '$userType',
            questions: { $sum: 1 },
            failed: { $sum: { $cond: [{ $eq: ['$status', 'ERROR'] }, 1, 0] } },
          },
        },
        { $sort: { questions: -1 } },
      ]),
      this.turns.aggregate<{ _id: string; uses: number }>([
        { $match: match },
        { $unwind: '$toolsUsed' },
        { $group: { _id: '$toolsUsed', uses: { $sum: 1 } } },
        { $sort: { uses: -1, _id: 1 } },
        { $limit: 10 },
      ]),
      this.turns
        .find({ ...match, status: 'ERROR' }, { createdAt: 1, userType: 1, error: 1 })
        .sort({ createdAt: -1 })
        .limit(5)
        .lean<Array<{ createdAt?: Date; userType: string; error?: string }>>()
        .exec(),
    ]);
    const total = totals[0];
    const questions = total?.questions ?? 0;
    const rated = (total?.up ?? 0) + (total?.down ?? 0);
    return {
      days,
      from: from.toISOString(),
      questions,
      failed: total?.failed ?? 0,
      errorRatePercent: questions > 0 ? Math.round(((total?.failed ?? 0) / questions) * 100) : 0,
      averageMs: Math.round(total?.averageMs ?? 0),
      slowestMs: total?.slowestMs ?? 0,
      promptTokens: total?.promptTokens ?? 0,
      completionTokens: total?.completionTokens ?? 0,
      streamed: total?.streamed ?? 0,
      thumbsUp: total?.up ?? 0,
      thumbsDown: total?.down ?? 0,
      thumbsUpPercent: rated > 0 ? Math.round(((total?.up ?? 0) / rated) * 100) : null,
      perApp: apps.map((row) => ({
        app: APP_OF_USER_TYPE[row._id] ?? row._id,
        questions: row.questions,
        failed: row.failed,
      })),
      topTools: tools.map((row) => ({ tool: row._id, uses: row.uses })),
      latestFailures: failures.map((row) => ({
        at: (row.createdAt ?? now).toISOString(),
        app: APP_OF_USER_TYPE[row.userType] ?? row.userType,
        error: row.error ?? '',
      })),
    };
  }
}

/** Admin: the assistant's quality numbers. Abra staff with settings.read. */
@ApiTags('assistant')
@Controller('admin/assistant')
@UseGuards(PlatformStaffOnlyGuard)
export class AssistantInsightsController {
  constructor(private readonly service: AssistantInsightsService) {}

  // permission: settings.read (staff only) | audit: none
  @Get('insights')
  @RequirePermission('settings.read')
  @ApiOperation({
    summary: 'How the assistant is doing',
    description:
      'Abra staff with settings.read. Over the last `days` (1 to 90, default 7): questions per ' +
      'app, failures and error rate, answer time, tokens, thumbs up and down, top tools, latest ' +
      'failures. Counted from assistant_turns, which never hold the text of a conversation.',
  })
  insights(@Query() query: InsightsQueryDto): Promise<AssistantInsightsView> {
    return this.service.insights(query.days);
  }
}
