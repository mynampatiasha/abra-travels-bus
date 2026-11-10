import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { OutboxService } from '../../events/outbox.service';
import { AuditLogService } from '../audit-logs/services/audit-log.service';
import { OPERATOR_MODEL, type Operator } from '../operators/schemas/operator.schema';
import { EffectivePermissionsService } from '../rbac/services/effective-permissions.service';
import { USER_MODEL, type User } from '../users/schemas/user.schema';
import { type RemindOperatorReportDto } from './dto/driver_rules.dto';
import { DRIVER_REPORT_MODEL, type DriverReport } from './schemas/driver-report.schema';
import { DRIVER_RULE_MODEL, type DriverRule } from './schemas/driver-rule.schema';
import { TRIP_CHECK_MODEL, type TripCheck } from './schemas/trip-check.schema';

export interface DriverReportListQuery {
  q?: string;
  status?: string;
  typeId?: string;
  driverId?: string;
  operatorId?: string;
  limit?: number;
  offset?: number;
}

export interface TripCheckListQuery {
  q?: string;
  result?: string;
  kind?: string;
  operatorId?: string;
  limit?: number;
  offset?: number;
}

@Injectable()
export class DriverReportsAdminManageService {
  constructor(
    @InjectModel(DRIVER_REPORT_MODEL) private readonly driverReports: Model<DriverReport>,
    @InjectModel(TRIP_CHECK_MODEL) private readonly tripChecks: Model<TripCheck>,
    @InjectModel(DRIVER_RULE_MODEL) private readonly driverRules: Model<DriverRule>,
    @InjectModel(OPERATOR_MODEL) private readonly operators: Model<Operator>,
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    private readonly outbox: OutboxService,
    private readonly audit: AuditLogService,
    private readonly permissions: EffectivePermissionsService,
    private readonly transactions: TransactionRunner,
  ) {}

  async getReports(query: DriverReportListQuery) {
    const filter: Record<string, any> = {};

    if (query.status && query.status !== 'All') {
      filter.status = query.status.toUpperCase();
    }
    if (query.typeId && query.typeId !== 'All') {
      filter.typeId = query.typeId;
    }
    if (query.driverId && query.driverId !== 'All' && Types.ObjectId.isValid(query.driverId)) {
      filter.driverId = new Types.ObjectId(query.driverId);
    }
    if (query.operatorId && query.operatorId !== 'All' && Types.ObjectId.isValid(query.operatorId)) {
      filter.operatorId = new Types.ObjectId(query.operatorId);
    }
    if (query.q && query.q.trim()) {
      const regex = new RegExp(query.q.trim(), 'i');
      filter.$or = [{ driver: regex }, { typeName: regex }, { period: regex }];
    }

    const limit = Math.max(1, Math.min(100, Number(query.limit) || 50));
    const offset = Math.max(0, Number(query.offset) || 0);

    const [rows, total] = await Promise.all([
      this.driverReports.find(filter).sort({ submittedAt: -1, createdAt: -1 }).skip(offset).limit(limit).lean().exec(),
      this.driverReports.countDocuments(filter).exec(),
    ]);

    const opIds = [...new Set(rows.map((r) => r.operatorId?.toString()).filter(Boolean))];
    const opDocs = await this.operators
      .find({ _id: { $in: opIds.map((id) => new Types.ObjectId(id)) } })
      .lean<(Operator & { _id: Types.ObjectId })[]>()
      .exec();
    const opMap = new Map(opDocs.map((o) => [o._id.toString(), o.displayName || o.companyName || 'Operator']));

    const items = rows.map((r) => ({
      ...r,
      id: (r as any)._id.toHexString(),
      operatorName: opMap.get(r.operatorId?.toString() ?? '') ?? 'Operator',
    }));

    return { items, total, limit, offset };
  }

  async getStats() {
    const [waitingReview, sentBack, tripsPastFailedCheck] = await Promise.all([
      this.driverReports.countDocuments({ status: 'SUBMITTED' }).exec(),
      this.driverReports.countDocuments({ status: 'RETURNED' }).exec(),
      this.tripChecks.countDocuments({ result: 'OVERRIDDEN' }).exec(),
    ]);

    const missing = await this.getMissing();
    const overdueCount = missing.filter((m) => m.state === 'OVERDUE').length;

    return {
      dueOrLate: overdueCount,
      waitingReview,
      sentBack,
      tripsPastFailedCheck,
    };
  }

  async getMissing() {
    const drivers = await this.users.find({ userType: 'DRIVER' }).lean<(User & { _id: Types.ObjectId; operatorId?: Types.ObjectId })[]>().exec();
    const opDocs = await this.operators.find().lean<(Operator & { _id: Types.ObjectId })[]>().exec();
    const opMap = new Map(opDocs.map((o) => [o._id.toString(), o.displayName || o.companyName || 'Operator']));

    const missingList: Array<{
      driverId: string;
      driver: string;
      operatorId: string;
      operator: string;
      reportType: string;
      typeId: string;
      period: string;
      due: string;
      state: 'DUE' | 'OVERDUE';
    }> = [];

    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    for (const d of drivers) {
      const opId = d.operatorId ? d.operatorId.toString() : '';
      if (!opId) continue;

      const existing = await this.driverReports.findOne({
        operatorId: d.operatorId,
        driverId: d._id,
        typeId: 'daily',
        period: today,
        status: { $in: ['SUBMITTED', 'APPROVED'] },
      }).lean().exec();

      if (!existing) {
        missingList.push({
          driverId: d._id.toHexString(),
          driver: d.name || d.email || 'Driver',
          operatorId: opId,
          operator: opMap.get(opId) ?? 'Operator',
          reportType: 'Daily report',
          typeId: 'daily',
          period: today,
          due: `${today} 22:00`,
          state: now.getUTCHours() >= 22 ? 'OVERDUE' : 'DUE',
        });
      }
    }

    return missingList;
  }

  async remindOperator(dto: RemindOperatorReportDto, actor: AuthenticatedUserActor) {
    const roleKeys = (await this.permissions.forActor(actor)).roleKeys;

    await this.transactions.run(async (session) => {
      await this.outbox.record(
        {
          type: 'report.reminder',
          aggregateType: 'driver_report',
          aggregateId: dto.operatorId,
          payload: {
            operatorId: dto.operatorId,
            driverName: dto.driverName,
            reportType: dto.reportType,
            period: dto.period,
            target: 'OPERATOR',
          },
        },
        session,
      );

      const opId = Types.ObjectId.isValid(dto.operatorId) ? new Types.ObjectId(dto.operatorId) : new Types.ObjectId();
      await this.audit.record(
        {
          actor,
          actorRoleKeys: roleKeys,
          action: 'driver-report.operator-reminded',
          entityType: 'driver_report',
          entityId: opId,
          before: {},
          after: dto as unknown as Record<string, unknown>,
          reason: `Told operator about missing report: ${dto.driverName} - ${dto.reportType}`,
        },
        session,
      );
    });

    return { sent: true, message: `Operator notified of missing ${dto.reportType}.` };
  }

  async exportCsv(query: DriverReportListQuery): Promise<{ filename: string; contentType: string; data: string }> {
    const result = await this.getReports({ ...query, limit: 1000 });
    const rows = ['Report,Driver,Operator,Sent,Status,Files'];

    for (const r of result.items) {
      const fileCount = Object.values(r.files ?? {}).reduce((acc: number, f: any) => acc + (f?.length ?? 0), 0);
      rows.push(
        [
          `"${(r.typeName || '').replace(/"/g, '""')}"`,
          `"${(r.driver || '').replace(/"/g, '""')}"`,
          `"${(r.operatorName || '').replace(/"/g, '""')}"`,
          r.submittedAt ? new Date(r.submittedAt).toISOString() : '-',
          r.status,
          fileCount.toString(),
        ].join(','),
      );
    }

    return {
      filename: 'driver-reports.csv',
      contentType: 'text/csv',
      data: rows.join('\r\n'),
    };
  }

  async getReportById(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Report not found.');
    }
    const report = await this.driverReports.findById(new Types.ObjectId(id)).lean<DriverReport & { _id: Types.ObjectId }>().exec();
    if (!report) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Report not found.');
    }

    let operatorName = 'Operator';
    if (report.operatorId) {
      const op = await this.operators.findById(report.operatorId).lean<Operator>().exec();
      if (op) operatorName = op.displayName || op.companyName || 'Operator';
    }

    return {
      ...report,
      id: report._id.toHexString(),
      operatorName,
    };
  }

  async getTripChecks(query: TripCheckListQuery) {
    const filter: Record<string, any> = {};

    if (query.result && query.result !== 'All') {
      filter.result = query.result.toUpperCase();
    }
    if (query.kind && query.kind !== 'All') {
      filter.kind = query.kind.toUpperCase();
    }
    if (query.operatorId && query.operatorId !== 'All' && Types.ObjectId.isValid(query.operatorId)) {
      filter.operatorId = new Types.ObjectId(query.operatorId);
    }
    if (query.q && query.q.trim()) {
      const regex = new RegExp(query.q.trim(), 'i');
      filter.$or = [{ driver: regex }, { route: regex }, { tripCode: regex }];
    }

    const limit = Math.max(1, Math.min(100, Number(query.limit) || 50));
    const offset = Math.max(0, Number(query.offset) || 0);

    const [rows, total] = await Promise.all([
      this.tripChecks.find(filter).sort({ at: -1 }).skip(offset).limit(limit).lean<(TripCheck & { _id: Types.ObjectId })[]>().exec(),
      this.tripChecks.countDocuments(filter).exec(),
    ]);

    const opIds = [...new Set(rows.map((r) => r.operatorId?.toString()).filter(Boolean))];
    const opDocs = await this.operators.find({ _id: { $in: opIds.map((id) => new Types.ObjectId(id)) } }).lean<(Operator & { _id: Types.ObjectId })[]>().exec();
    const opMap = new Map(opDocs.map((o) => [o._id.toString(), o.displayName || o.companyName || 'Operator']));

    const items = rows.map((r) => ({
      ...r,
      id: r._id.toHexString(),
      operatorName: opMap.get(r.operatorId?.toString() ?? '') ?? 'Operator',
    }));

    return { items, total, limit, offset };
  }

  async getTripCheckById(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip check not found.');
    }
    const check = await this.tripChecks.findById(new Types.ObjectId(id)).lean<TripCheck & { _id: Types.ObjectId }>().exec();
    if (!check) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip check not found.');
    }

    let operatorName = 'Operator';
    if (check.operatorId) {
      const op = await this.operators.findById(check.operatorId).lean<Operator>().exec();
      if (op) operatorName = op.displayName || op.companyName || 'Operator';
    }

    return {
      ...check,
      id: check._id.toHexString(),
      operatorName,
    };
  }
}
