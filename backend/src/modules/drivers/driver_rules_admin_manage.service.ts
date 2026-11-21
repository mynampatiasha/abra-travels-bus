import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { type AuditAction } from '../audit-logs/schemas/audit-log.schema';
import { AuditLogService } from '../audit-logs/services/audit-log.service';
import { OPERATOR_MODEL, type Operator } from '../operators/schemas/operator.schema';
import { EffectivePermissionsService } from '../rbac/services/effective-permissions.service';
import {
  type AddQuestionDto,
  type CreateReportTypeDto,
  type CreateRuleItemDto,
  type UpdateReportTypeDto,
  type UpdateRuleItemDto,
} from './dto/driver_rules.dto';
import { DRIVER_RULE_MODEL, type DriverRule } from './schemas/driver-rule.schema';
import { RULE_DEFAULT_MODEL, type RuleDefault } from './schemas/rule-default.schema';
import {
  DEFAULT_END_ITEMS,
  DEFAULT_PRE_ITEMS,
  DEFAULT_REPORTS,
  type ReportType,
  type RuleItem,
} from './schemas/rule-item.types';
import { csvQuote } from './driver_csv';
import { newDriverRuleId } from './driver_ids';

@Injectable()
export class DriverRulesAdminManageService {
  constructor(
    @InjectModel(RULE_DEFAULT_MODEL) private readonly ruleDefaults: Model<RuleDefault>,
    @InjectModel(DRIVER_RULE_MODEL) private readonly driverRules: Model<DriverRule>,
    @InjectModel(OPERATOR_MODEL) private readonly operators: Model<Operator>,
    private readonly audit: AuditLogService,
    private readonly permissions: EffectivePermissionsService,
    private readonly transactions: TransactionRunner,
  ) {}

  private async recordAudit(
    actor: AuthenticatedUserActor,
    action: AuditAction,
    entityType: string,
    entityId?: Types.ObjectId,
    after: Record<string, unknown> = {},
    before: Record<string, unknown> = {},
    reason?: string,
  ): Promise<void> {
    const roleKeys = (await this.permissions.forActor(actor)).roleKeys;
    await this.transactions.run(async (session) => {
      await this.audit.record(
        {
          actor,
          actorRoleKeys: roleKeys,
          action,
          entityType,
          entityId: entityId ?? new Types.ObjectId(),
          before,
          after,
          reason,
        },
        session,
      );
    });
  }

  async getDefaults(): Promise<RuleDefault> {
    let doc = await this.ruleDefaults.findOne().exec();
    if (!doc) {
      doc = await this.ruleDefaults.create({
        pre: DEFAULT_PRE_ITEMS,
        end: DEFAULT_END_ITEMS,
        reports: DEFAULT_REPORTS,
        updated: new Date(),
      });
    }
    return doc.toObject();
  }

  async pushMinimum(actor: AuthenticatedUserActor): Promise<{ added: number; message: string }> {
    const defaults = await this.getDefaults();
    const lockedPre = defaults.pre.filter((item) => item.locked);
    const lockedEnd = defaults.end.filter((item) => item.locked);

    const allOps = await this.operators.find().lean<(Operator & { _id: Types.ObjectId })[]>().exec();
    let totalAdded = 0;

    for (const op of allOps) {
      let ruleSet = await this.driverRules.findOne({ operatorId: op._id }).exec();
      if (!ruleSet) {
        ruleSet = new this.driverRules({
          operatorId: op._id,
          pre: [...defaults.pre],
          end: [...defaults.end],
          reports: [...defaults.reports],
          updated: new Date(),
        });
        totalAdded += lockedPre.length + lockedEnd.length;
        await ruleSet.save();
        continue;
      }

      for (const locked of lockedPre) {
        const existing = ruleSet.pre.find((i) => i.id === locked.id);
        if (!existing) {
          ruleSet.pre.unshift({ ...locked });
          totalAdded++;
        } else {
          existing.locked = true;
          existing.level = 'BLOCK';
          existing.active = true;
        }
      }

      for (const locked of lockedEnd) {
        const existing = ruleSet.end.find((i) => i.id === locked.id);
        if (!existing) {
          ruleSet.end.unshift({ ...locked });
          totalAdded++;
        } else {
          existing.locked = true;
          existing.level = 'BLOCK';
          existing.active = true;
        }
      }

      ruleSet.updated = new Date();
      ruleSet.markModified('pre');
      ruleSet.markModified('end');
      await ruleSet.save();
    }

    await this.recordAudit(
      actor,
      'driver-rule.pushed',
      'driver_rules',
      undefined,
      { added: totalAdded },
      {},
      'Pushed driver rule minimum across operators',
    );

    return {
      added: totalAdded,
      message: `Done. ${totalAdded} item(s) added across operators.`,
    };
  }

  async exportCsv(): Promise<{ filename: string; contentType: string; data: string }> {
    const doc = await this.getDefaults();
    const rows: string[] = ['Kind,Item,Rule,Photo,Applies to,On,Locked'];

    for (const item of doc.pre) {
      rows.push(
        [
          'Before the trip',
          csvQuote(item.label),
          item.level === 'BLOCK' ? 'Blocks the trip' : 'Warns only',
          item.photo ? 'Required' : 'No',
          item.scope,
          item.active ? 'Yes' : 'No',
          item.locked ? 'Yes' : 'No',
        ].join(','),
      );
    }

    for (const item of doc.end) {
      rows.push(
        [
          'After the trip',
          csvQuote(item.label),
          item.level === 'BLOCK' ? 'Blocks the trip' : 'Warns only',
          item.photo ? 'Required' : 'No',
          item.scope,
          item.active ? 'Yes' : 'No',
          item.locked ? 'Yes' : 'No',
        ].join(','),
      );
    }

    return {
      filename: 'driver-rules-defaults.csv',
      contentType: 'text/csv',
      data: rows.join('\r\n'),
    };
  }

  async addItem(dto: CreateRuleItemDto, actor: AuthenticatedUserActor): Promise<RuleDefault> {
    const existing = await this.ruleDefaults.findOne().exec();
    const doc = existing ?? (await this.ruleDefaults.create({
      pre: DEFAULT_PRE_ITEMS,
      end: DEFAULT_END_ITEMS,
      reports: DEFAULT_REPORTS,
      updated: new Date(),
    }));

    const kind = dto.kind;
    const isAuto = dto.type === 'auto';
    const opts = isAuto ? [] : dto.opts ?? [];
    if (dto.type === 'choice' && opts.length < 2) {
      throw new ApiException('VALIDATION_FAILED', 'Give at least two choices');
    }
    const bad = isAuto ? 'No' : dto.type === 'number' ? 'No' : (dto.bad ?? 'No').trim();
    if (dto.type === 'choice' && !opts.includes(bad)) {
      throw new ApiException('VALIDATION_FAILED', 'Pick one of the choices');
    }
    if (dto.type === 'yesno' && !['Yes', 'No'].includes(bad)) {
      throw new ApiException('VALIDATION_FAILED', 'Use Yes or No');
    }

    const newItem: RuleItem = {
      id: newDriverRuleId('c'),
      label: dto.label.trim(),
      type: dto.type,
      opts,
      bad,
      level: dto.level,
      photo: isAuto ? false : Boolean(dto.photo),
      scope: dto.scope,
      active: true,
      locked: Boolean(dto.locked),
    };

    doc[kind].push(newItem);
    doc.updated = new Date();
    doc.markModified(kind);
    await doc.save();

    await this.recordAudit(
      actor,
      'driver-rule.saved',
      'driver_rules',
      doc._id,
      newItem as unknown as Record<string, unknown>,
      {},
      `Added ${kind} rule: ${newItem.label}`,
    );

    return doc.toObject();
  }

  async updateItem(
    kind: 'pre' | 'end',
    id: string,
    dto: UpdateRuleItemDto,
    actor: AuthenticatedUserActor,
  ): Promise<RuleDefault> {
    const doc = await this.ruleDefaults.findOne().exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Rule defaults not found.');
    }

    const item = doc[kind].find((x) => x.id === id);
    if (!item) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Item "${id}" not found.`);
    }

    // The locked minimum stays a must-pass check even for Abra staff; it is what "push the minimum" restores
    if (item.locked && dto.level !== undefined && dto.level !== 'BLOCK') {
      throw new ApiException('VALIDATION_FAILED', 'Cannot change severity of locked Abra minimum item.');
    }
    if (item.locked && dto.active === false) {
      throw new ApiException('VALIDATION_FAILED', 'This is part of the Abra minimum and cannot be turned off.');
    }
    if (item.locked && dto.locked === false) {
      throw new ApiException('VALIDATION_FAILED', 'This is part of the Abra minimum and cannot be unlocked.');
    }
    if (dto.label !== undefined) item.label = dto.label.trim();
    if (dto.type !== undefined) item.type = dto.type;
    if (dto.opts !== undefined) item.opts = dto.opts;
    if (dto.bad !== undefined) item.bad = dto.bad;
    if (dto.level !== undefined) item.level = dto.level;
    if (dto.photo !== undefined) item.photo = dto.photo;
    if (dto.scope !== undefined) item.scope = dto.scope;
    if (dto.locked !== undefined) item.locked = dto.locked;
    if (dto.active !== undefined) item.active = dto.active;

    doc.updated = new Date();
    doc.markModified(kind);
    await doc.save();

    await this.recordAudit(
      actor,
      'driver-rule.saved',
      'driver_rules',
      doc._id,
      item as unknown as Record<string, unknown>,
      {},
      `Updated rule: ${item.label}`,
    );

    return doc.toObject();
  }

  async toggleItemActive(
    kind: 'pre' | 'end',
    id: string,
    actor: AuthenticatedUserActor,
  ): Promise<RuleDefault> {
    const doc = await this.ruleDefaults.findOne().exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Rule defaults not found.');
    }
    const item = doc[kind].find((x) => x.id === id);
    if (!item) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Item "${id}" not found.`);
    }

    if (item.locked && item.active) {
      throw new ApiException('VALIDATION_FAILED', 'This is part of the Abra minimum and cannot be turned off.');
    }
    item.active = !item.active;
    doc.updated = new Date();
    doc.markModified(kind);
    await doc.save();

    await this.recordAudit(
      actor,
      'driver-rule.changed',
      'driver_rules',
      doc._id,
      { id, active: item.active },
      {},
      `Toggled active for rule: ${item.label}`,
    );

    return doc.toObject();
  }

  async reorderItems(kind: 'pre' | 'end', itemIds: string[]): Promise<RuleDefault> {
    const doc = await this.ruleDefaults.findOne().exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Rule defaults not found.');
    }

    const map = new Map(doc[kind].map((i) => [i.id, i]));
    const reordered: RuleItem[] = [];
    for (const id of itemIds) {
      const it = map.get(id);
      if (it) {
        reordered.push(it);
        map.delete(id);
      }
    }
    for (const remaining of map.values()) {
      reordered.push(remaining);
    }

    doc[kind] = reordered;
    doc.updated = new Date();
    doc.markModified(kind);
    await doc.save();
    return doc.toObject();
  }

  async deleteItem(
    kind: 'pre' | 'end',
    id: string,
    actor: AuthenticatedUserActor,
  ): Promise<RuleDefault> {
    const doc = await this.ruleDefaults.findOne().exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Rule defaults not found.');
    }
    const idx = doc[kind].findIndex((x) => x.id === id);
    if (idx === -1) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Item "${id}" not found.`);
    }
    const item = doc[kind][idx];
    if (!item) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Item "${id}" not found.`);
    }
    if (item.locked) {
      throw new ApiException('VALIDATION_FAILED', "Abra's minimum cannot be removed");
    }

    doc[kind].splice(idx, 1);
    doc.updated = new Date();
    doc.markModified(kind);
    await doc.save();

    await this.recordAudit(
      actor,
      'driver-rule.removed',
      'driver_rules',
      doc._id,
      {},
      item as unknown as Record<string, unknown>,
      `Removed rule: ${item.label}`,
    );

    return doc.toObject();
  }

  async addReportType(dto: CreateReportTypeDto, actor: AuthenticatedUserActor): Promise<RuleDefault> {
    const doc = await this.getDefaults();
    const existing = doc.reports.find(
      (r) => r.name.toLowerCase() === dto.name.trim().toLowerCase(),
    );
    if (existing) {
      throw new ApiException('VALIDATION_FAILED', 'You already have a report with this name');
    }

    const newReport: ReportType = {
      id: newDriverRuleId('r'),
      name: dto.name.trim(),
      freq: dto.freq,
      dueTime: dto.freq === 'EVENT' ? '' : (dto.dueTime || '22:00'),
      dueDay: dto.freq === 'WEEKLY' ? (dto.dueDay || 'Sun') : '',
      active: dto.active !== undefined ? dto.active : true,
      fields: [
        {
          id: 'notes',
          label: 'What do you want to tell us',
          type: 'text',
          required: true,
          opts: [],
          auto: '',
        },
      ],
    };

    const updated = await this.ruleDefaults.findOneAndUpdate(
      { _id: doc._id },
      { $push: { reports: newReport }, $set: { updated: new Date() } },
      { new: true },
    ).exec();

    await this.recordAudit(
      actor,
      'driver-report-type.saved',
      'report_type',
      doc._id,
      newReport as unknown as Record<string, unknown>,
      {},
      `Added report type: ${newReport.name}`,
    );

    return updated ? updated.toObject() : doc;
  }

  async updateReportType(
    id: string,
    dto: UpdateReportTypeDto,
    actor: AuthenticatedUserActor,
  ): Promise<RuleDefault> {
    const doc = await this.ruleDefaults.findOne().exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Rule defaults not found.');
    }
    const rt = doc.reports.find((r) => r.id === id);
    if (!rt) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Report type "${id}" not found.`);
    }

    if (dto.name !== undefined) {
      const conflict = doc.reports.find(
        (r) => r.id !== id && r.name.toLowerCase() === dto.name!.trim().toLowerCase(),
      );
      if (conflict) {
        throw new ApiException('VALIDATION_FAILED', 'You already have a report with this name');
      }
      rt.name = dto.name.trim();
    }
    if (dto.freq !== undefined) rt.freq = dto.freq;
    if (dto.dueTime !== undefined) rt.dueTime = dto.dueTime;
    if (dto.dueDay !== undefined) rt.dueDay = dto.dueDay;
    if (dto.active !== undefined) rt.active = dto.active;

    doc.updated = new Date();
    doc.markModified('reports');
    await doc.save();

    await this.recordAudit(
      actor,
      'driver-report-type.saved',
      'report_type',
      doc._id,
      rt as unknown as Record<string, unknown>,
      {},
      `Updated report type: ${rt.name}`,
    );

    return doc.toObject();
  }

  async toggleReportTypeActive(id: string, actor: AuthenticatedUserActor): Promise<RuleDefault> {
    const doc = await this.ruleDefaults.findOne().exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Rule defaults not found.');
    }
    const rt = doc.reports.find((r) => r.id === id);
    if (!rt) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Report type "${id}" not found.`);
    }

    rt.active = !rt.active;
    doc.updated = new Date();
    doc.markModified('reports');
    await doc.save();

    await this.recordAudit(
      actor,
      'driver-report-type.changed',
      'report_type',
      doc._id,
      { id, active: rt.active },
      {},
      `Toggled active for report type: ${rt.name}`,
    );

    return doc.toObject();
  }

  async deleteReportType(id: string, actor: AuthenticatedUserActor): Promise<RuleDefault> {
    const doc = await this.ruleDefaults.findOne().exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Rule defaults not found.');
    }
    const idx = doc.reports.findIndex((r) => r.id === id);
    if (idx === -1) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Report type "${id}" not found.`);
    }
    const rt = doc.reports[idx];
    if (!rt) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Report type "${id}" not found.`);
    }
    doc.reports.splice(idx, 1);
    doc.updated = new Date();
    doc.markModified('reports');
    await doc.save();

    await this.recordAudit(
      actor,
      'driver-report-type.removed',
      'report_type',
      doc._id,
      {},
      rt as unknown as Record<string, unknown>,
      `Removed report type: ${rt.name}`,
    );

    return doc.toObject();
  }

  async addQuestion(
    reportTypeId: string,
    dto: AddQuestionDto,
    actor: AuthenticatedUserActor,
  ): Promise<RuleDefault> {
    const doc = await this.ruleDefaults.findOne().exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Rule defaults not found.');
    }
    const rt = doc.reports.find((r) => r.id === reportTypeId);
    if (!rt) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Report type "${reportTypeId}" not found.`);
    }

    const opts = dto.opts ?? [];
    if (dto.type === 'choice' && opts.length < 2) {
      throw new ApiException('VALIDATION_FAILED', 'Give at least two choices');
    }

    const q = {
      id: newDriverRuleId('q'),
      label: dto.label.trim(),
      type: dto.type,
      opts,
      required: Boolean(dto.required),
      auto: '',
    };
    rt.fields.push(q);
    doc.updated = new Date();
    doc.markModified('reports');
    await doc.save();

    await this.recordAudit(
      actor,
      'driver-report-type.question-added',
      'report_type',
      doc._id,
      { reportTypeId, question: q },
      {},
      `Added question to ${rt.name}: ${q.label}`,
    );

    return doc.toObject();
  }

  async deleteQuestion(
    reportTypeId: string,
    qid: string,
    actor: AuthenticatedUserActor,
  ): Promise<RuleDefault> {
    const doc = await this.ruleDefaults.findOne().exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Rule defaults not found.');
    }
    const rt = doc.reports.find((r) => r.id === reportTypeId);
    if (!rt) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Report type "${reportTypeId}" not found.`);
    }
    const qIdx = rt.fields.findIndex((f) => f.id === qid);
    if (qIdx === -1) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Question "${qid}" not found.`);
    }
    const removed = rt.fields[qIdx];
    if (!removed) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Question "${qid}" not found.`);
    }
    rt.fields.splice(qIdx, 1);
    doc.updated = new Date();
    doc.markModified('reports');
    await doc.save();

    await this.recordAudit(
      actor,
      'driver-report-type.question-removed',
      'report_type',
      doc._id,
      {},
      { reportTypeId, question: removed },
      `Removed question from ${rt.name}: ${removed.label}`,
    );

    return doc.toObject();
  }

  async reorderQuestions(reportTypeId: string, questionIds: string[]): Promise<RuleDefault> {
    const doc = await this.ruleDefaults.findOne().exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Rule defaults not found.');
    }
    const rt = doc.reports.find((r) => r.id === reportTypeId);
    if (!rt) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Report type "${reportTypeId}" not found.`);
    }

    const map = new Map(rt.fields.map((f) => [f.id, f]));
    const reordered: any[] = [];
    for (const qid of questionIds) {
      const f = map.get(qid);
      if (f) {
        reordered.push(f);
        map.delete(qid);
      }
    }
    for (const remaining of map.values()) {
      reordered.push(remaining);
    }
    rt.fields = reordered;
    doc.updated = new Date();
    doc.markModified('reports');
    await doc.save();
    return doc.toObject();
  }
}
