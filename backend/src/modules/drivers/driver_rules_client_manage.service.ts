import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { type AuditAction } from '../audit-logs/schemas/audit-log.schema';
import { AuditLogService } from '../audit-logs/services/audit-log.service';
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
export class DriverRulesClientManageService {
  constructor(
    @InjectModel(DRIVER_RULE_MODEL) private readonly driverRules: Model<DriverRule>,
    @InjectModel(RULE_DEFAULT_MODEL) private readonly ruleDefaults: Model<RuleDefault>,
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

  private async getDefaults(): Promise<RuleDefault> {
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

  async getRules(operatorId: string): Promise<DriverRule> {
    if (!Types.ObjectId.isValid(operatorId)) {
      throw new ApiException('VALIDATION_FAILED', 'Invalid operator ID.');
    }
    const opOid = new Types.ObjectId(operatorId);
    let doc = await this.driverRules.findOne({ operatorId: opOid }).exec();
    if (!doc) {
      const def = await this.getDefaults();
      doc = await this.driverRules.create({
        operatorId: opOid,
        pre: JSON.parse(JSON.stringify(def.pre)),
        end: JSON.parse(JSON.stringify(def.end)),
        reports: JSON.parse(JSON.stringify(def.reports)),
        updated: new Date(),
      });
    }
    return doc.toObject();
  }

  async resetToDefaults(
    operatorId: string,
    actor: AuthenticatedUserActor,
  ): Promise<DriverRule> {
    const opOid = new Types.ObjectId(operatorId);
    const def = await this.getDefaults();

    let doc = await this.driverRules.findOne({ operatorId: opOid }).exec();
    if (!doc) {
      doc = new this.driverRules({ operatorId: opOid });
    }

    doc.pre = JSON.parse(JSON.stringify(def.pre));
    doc.end = JSON.parse(JSON.stringify(def.end));
    doc.reports = JSON.parse(JSON.stringify(def.reports));
    doc.updated = new Date();
    doc.markModified('pre');
    doc.markModified('end');
    doc.markModified('reports');
    await doc.save();

    await this.recordAudit(
      actor,
      'driver-rule.reset',
      'driver_rules',
      doc._id,
      {},
      {},
      'Reset operator driver rules to Abra defaults',
    );

    return doc.toObject();
  }

  async exportCsv(operatorId: string): Promise<{ filename: string; contentType: string; data: string }> {
    const doc = await this.getRules(operatorId);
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
      filename: `driver-rules-${operatorId}.csv`,
      contentType: 'text/csv',
      data: rows.join('\r\n'),
    };
  }

  async addItem(
    operatorId: string,
    dto: CreateRuleItemDto,
    actor: AuthenticatedUserActor,
  ): Promise<DriverRule> {
    const opOid = new Types.ObjectId(operatorId);
    let doc = await this.driverRules.findOne({ operatorId: opOid }).exec();
    if (!doc) {
      await this.getRules(operatorId);
      doc = await this.driverRules.findOne({ operatorId: opOid }).exec();
    }
    if (!doc) throw new ApiException('RESOURCE_NOT_FOUND', 'Driver rules not found.');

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
      locked: false,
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
      `Operator added rule: ${newItem.label}`,
    );

    return doc.toObject();
  }

  async updateItem(
    operatorId: string,
    kind: 'pre' | 'end',
    id: string,
    dto: UpdateRuleItemDto,
    actor: AuthenticatedUserActor,
  ): Promise<DriverRule> {
    const doc = await this.driverRules.findOne({ operatorId: new Types.ObjectId(operatorId) }).exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Driver rules not found.');
    }
    const item = doc[kind].find((x) => x.id === id);
    if (!item) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Item "${id}" not found.`);
    }

    if (item.locked) {
      if (dto.level && dto.level !== 'BLOCK') {
        throw new ApiException('VALIDATION_FAILED', 'Cannot change severity of locked Abra minimum item.');
      }
      if (dto.locked === false) {
        throw new ApiException('VALIDATION_FAILED', 'This is part of the Abra minimum and cannot be unlocked.');
      }
    } else {
      if (dto.label !== undefined) item.label = dto.label.trim();
      if (dto.level !== undefined) item.level = dto.level;
    }

    if (dto.type !== undefined && !item.locked) item.type = dto.type;
    // The Abra minimum keeps its wording, answers and scope: an operator can only ask for a photo on top
    if (!item.locked) {
      if (dto.opts !== undefined) item.opts = dto.opts;
      if (dto.bad !== undefined) item.bad = dto.bad;
      if (dto.scope !== undefined) item.scope = dto.scope;
    }
    if (dto.photo !== undefined) item.photo = dto.photo;
    if (dto.active !== undefined) {
      if (item.locked && !dto.active) {
        throw new ApiException('VALIDATION_FAILED', 'This is part of the Abra minimum and cannot be turned off');
      }
      item.active = dto.active;
    }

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
      `Operator updated rule: ${item.label}`,
    );

    return doc.toObject();
  }

  async toggleItemActive(
    operatorId: string,
    kind: 'pre' | 'end',
    id: string,
    actor: AuthenticatedUserActor,
  ): Promise<DriverRule> {
    const doc = await this.driverRules.findOne({ operatorId: new Types.ObjectId(operatorId) }).exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Driver rules not found.');
    }
    const item = doc[kind].find((x) => x.id === id);
    if (!item) {
      throw new ApiException('RESOURCE_NOT_FOUND', `Item "${id}" not found.`);
    }
    if (item.locked) {
      throw new ApiException('VALIDATION_FAILED', 'This is part of the Abra minimum and cannot be turned off');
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
      `Operator toggled active for rule: ${item.label}`,
    );

    return doc.toObject();
  }

  async reorderItems(
    operatorId: string,
    kind: 'pre' | 'end',
    itemIds: string[],
  ): Promise<DriverRule> {
    const doc = await this.driverRules.findOne({ operatorId: new Types.ObjectId(operatorId) }).exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Driver rules not found.');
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
    operatorId: string,
    kind: 'pre' | 'end',
    id: string,
    actor: AuthenticatedUserActor,
  ): Promise<DriverRule> {
    const doc = await this.driverRules.findOne({ operatorId: new Types.ObjectId(operatorId) }).exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Driver rules not found.');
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
      `Operator removed rule: ${item.label}`,
    );

    return doc.toObject();
  }

  async addReportType(
    operatorId: string,
    dto: CreateReportTypeDto,
    actor: AuthenticatedUserActor,
  ): Promise<DriverRule> {
    const opOid = new Types.ObjectId(operatorId);
    let doc = await this.driverRules.findOne({ operatorId: opOid }).exec();
    if (!doc) {
      await this.getRules(operatorId);
      doc = await this.driverRules.findOne({ operatorId: opOid }).exec();
    }
    if (!doc) throw new ApiException('RESOURCE_NOT_FOUND', 'Driver rules not found.');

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

    doc.reports.push(newReport);
    doc.updated = new Date();
    doc.markModified('reports');
    await doc.save();

    await this.recordAudit(
      actor,
      'driver-report-type.saved',
      'report_type',
      doc._id,
      newReport as unknown as Record<string, unknown>,
      {},
      `Operator added report type: ${newReport.name}`,
    );

    return doc.toObject();
  }

  async updateReportType(
    operatorId: string,
    id: string,
    dto: UpdateReportTypeDto,
    actor: AuthenticatedUserActor,
  ): Promise<DriverRule> {
    const doc = await this.driverRules.findOne({ operatorId: new Types.ObjectId(operatorId) }).exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Driver rules not found.');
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
      `Operator updated report type: ${rt.name}`,
    );

    return doc.toObject();
  }

  async toggleReportTypeActive(
    operatorId: string,
    id: string,
    actor: AuthenticatedUserActor,
  ): Promise<DriverRule> {
    const doc = await this.driverRules.findOne({ operatorId: new Types.ObjectId(operatorId) }).exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Driver rules not found.');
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
      `Operator toggled active for report type: ${rt.name}`,
    );

    return doc.toObject();
  }

  async deleteReportType(
    operatorId: string,
    id: string,
    actor: AuthenticatedUserActor,
  ): Promise<DriverRule> {
    const doc = await this.driverRules.findOne({ operatorId: new Types.ObjectId(operatorId) }).exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Driver rules not found.');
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
      `Operator removed report type: ${rt.name}`,
    );

    return doc.toObject();
  }

  async addQuestion(
    operatorId: string,
    reportTypeId: string,
    dto: AddQuestionDto,
    actor: AuthenticatedUserActor,
  ): Promise<DriverRule> {
    const doc = await this.driverRules.findOne({ operatorId: new Types.ObjectId(operatorId) }).exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Driver rules not found.');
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
      `Operator added question to ${rt.name}: ${q.label}`,
    );

    return doc.toObject();
  }

  async deleteQuestion(
    operatorId: string,
    reportTypeId: string,
    qid: string,
    actor: AuthenticatedUserActor,
  ): Promise<DriverRule> {
    const doc = await this.driverRules.findOne({ operatorId: new Types.ObjectId(operatorId) }).exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Driver rules not found.');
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
      `Operator removed question from ${rt.name}: ${removed.label}`,
    );

    return doc.toObject();
  }

  async reorderQuestions(
    operatorId: string,
    reportTypeId: string,
    questionIds: string[],
  ): Promise<DriverRule> {
    const doc = await this.driverRules.findOne({ operatorId: new Types.ObjectId(operatorId) }).exec();
    if (!doc) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Driver rules not found.');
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
