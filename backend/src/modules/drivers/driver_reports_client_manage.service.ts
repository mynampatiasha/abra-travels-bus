import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { OutboxService } from '../../events/outbox.service';
import { AuditLogService } from '../audit-logs/services/audit-log.service';
import { EffectivePermissionsService } from '../rbac/services/effective-permissions.service';
import { USER_MODEL, type User } from '../users/schemas/user.schema';
import { type RemindDriverReportDto } from './dto/driver_rules.dto';
import { DRIVER_REPORT_MODEL, type DriverReport } from './schemas/driver-report.schema';
import { TRIP_CHECK_MODEL, type TripCheck } from './schemas/trip-check.schema';
import { csvQuote } from './driver_csv';

export interface ClientDriverReportQuery {
  q?: string;
  status?: string;
  typeId?: string;
  driverId?: string;
  limit?: number;
  offset?: number;
}

export interface ClientTripCheckQuery {
  q?: string;
  result?: string;
  kind?: string;
  limit?: number;
  offset?: number;
}

@Injectable()
export class DriverReportsClientManageService {
  constructor(
    @InjectModel(DRIVER_REPORT_MODEL) private readonly driverReports: Model<DriverReport>,
    @InjectModel(TRIP_CHECK_MODEL) private readonly tripChecks: Model<TripCheck>,
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    private readonly outbox: OutboxService,
    private readonly audit: AuditLogService,
    private readonly permissions: EffectivePermissionsService,
    private readonly transactions: TransactionRunner,
  ) {}

  async getReports(operatorId: string, query: ClientDriverReportQuery) {
    const opOid = new Types.ObjectId(operatorId);
    const filter: Record<string, any> = { operatorId: opOid };

    if (query.status && query.status !== 'All') {
      filter.status = query.status.toUpperCase();
    }
    if (query.typeId && query.typeId !== 'All') {
      filter.typeId = query.typeId;
    }
    if (query.driverId && query.driverId !== 'All' && Types.ObjectId.isValid(query.driverId)) {
      filter.driverId = new Types.ObjectId(query.driverId);
    }
    if (query.q && query.q.trim()) {
      const regex = new RegExp(query.q.trim(), 'i');
      filter.$or = [{ driver: regex }, { typeName: regex }, { period: regex }];
    }

    const limit = Math.max(1, Math.min(100, Number(query.limit) || 50));
    const offset = Math.max(0, Number(query.offset) || 0);

    const [rows, total] = await Promise.all([
      this.driverReports.find(filter).sort({ submittedAt: -1, createdAt: -1 }).skip(offset).limit(limit).lean<(DriverReport & { _id: Types.ObjectId })[]>().exec(),
      this.driverReports.countDocuments(filter).exec(),
    ]);

    const items = rows.map((r) => ({
      ...r,
      id: r._id.toHexString(),
    }));

    return { items, total, limit, offset };
  }

  async getStats(operatorId: string) {
    const opOid = new Types.ObjectId(operatorId);
    const [waitingReview, sentBack, tripsPastFailedCheck] = await Promise.all([
      this.driverReports.countDocuments({ operatorId: opOid, status: 'SUBMITTED' }).exec(),
      this.driverReports.countDocuments({ operatorId: opOid, status: 'RETURNED' }).exec(),
      this.tripChecks.countDocuments({ operatorId: opOid, result: 'OVERRIDDEN' }).exec(),
    ]);

    const missing = await this.getMissing(operatorId);
    const overdueCount = missing.filter((m) => m.state === 'OVERDUE').length;

    return {
      dueOrLate: overdueCount,
      waitingReview,
      sentBack,
      tripsPastFailedCheck,
    };
  }

  async getMissing(operatorId: string) {
    const opOid = new Types.ObjectId(operatorId);
    const drivers = await this.users
      .find({ operatorId: opOid, userType: 'DRIVER' })
      .lean<(User & { _id: Types.ObjectId })[]>()
      .exec();

    const missingList: Array<{
      driverId: string;
      driver: string;
      reportType: string;
      typeId: string;
      period: string;
      due: string;
      state: 'DUE' | 'OVERDUE';
    }> = [];

    const now = new Date();
    const today = now.toISOString().slice(0, 10);

    for (const d of drivers) {
      const existing = await this.driverReports
        .findOne({
          operatorId: opOid,
          driverId: d._id,
          typeId: 'daily',
          period: today,
          status: { $in: ['SUBMITTED', 'APPROVED'] },
        })
        .lean()
        .exec();

      if (!existing) {
        missingList.push({
          driverId: d._id.toHexString(),
          driver: d.name || d.email || 'Driver',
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

  async remindDriver(
    operatorId: string,
    dto: RemindDriverReportDto,
    actor: AuthenticatedUserActor,
  ) {
    const roleKeys = (await this.permissions.forActor(actor)).roleKeys;

    await this.transactions.run(async (session) => {
      await this.outbox.record(
        {
          type: 'report.reminder',
          aggregateType: 'driver_report',
          aggregateId: dto.driverId,
          payload: {
            operatorId,
            driverId: dto.driverId,
            driverName: dto.driverName,
            reportType: dto.reportType,
            period: dto.period,
            target: 'DRIVER',
          },
        },
        session,
      );

      const drvId = Types.ObjectId.isValid(dto.driverId) ? new Types.ObjectId(dto.driverId) : new Types.ObjectId();
      await this.audit.record(
        {
          actor,
          actorRoleKeys: roleKeys,
          action: 'driver-report.reminded',
          entityType: 'driver_report',
          entityId: drvId,
          before: {},
          after: dto as unknown as Record<string, unknown>,
          reason: `Reminded driver to send report: ${dto.driverName ?? dto.driverId} - ${dto.reportType}`,
        },
        session,
      );
    });

    return { sent: true, message: `Driver reminded about ${dto.reportType}.` };
  }

  async approveReport(
    operatorId: string,
    reportId: string,
    actor: AuthenticatedUserActor,
  ) {
    if (!Types.ObjectId.isValid(reportId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Report not found.');
    }
    const report = await this.driverReports.findOne({
      _id: new Types.ObjectId(reportId),
      operatorId: new Types.ObjectId(operatorId),
    }).exec();

    if (!report) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Report not found.');
    }

    const previousStatus = report.status;
    const reviewerName = (actor as any).name || 'Operator';
    const roleKeys = (await this.permissions.forActor(actor)).roleKeys;

    // Status change, event and audit row are one transaction: all three happen or none
    await this.transactions.run(async (session) => {
      const won = await this.driverReports
        .updateOne(
          { _id: report._id, status: 'SUBMITTED' },
          { $set: { status: 'APPROVED', reviewedBy: reviewerName, reviewedAt: new Date() } },
          { session },
        )
        .exec();
      if (won.modifiedCount !== 1) {
        throw new ApiException('VALIDATION_FAILED', 'This report is not waiting for review.');
      }
      await this.outbox.record(
        {
          type: 'report.reviewed',
          aggregateType: 'driver_report',
          aggregateId: report._id.toHexString(),
          payload: {
            reportId: report._id.toHexString(),
            driverId: report.driverId ? report.driverId.toHexString() : '',
            driverName: report.driver,
            reportType: report.typeName,
            period: report.period,
            status: 'APPROVED',
            operatorId,
          },
        },
        session,
      );

      await this.audit.record(
        {
          actor,
          actorRoleKeys: roleKeys,
          action: 'driver-report.approved',
          entityType: 'driver_report',
          entityId: report._id,
          before: { status: previousStatus },
          after: { status: 'APPROVED' },
          reason: `Approved driver report: ${report.typeName} for ${report.period}`,
        },
        session,
      );
    });

    report.status = 'APPROVED';

    return report.toObject();
  }

  async returnReport(
    operatorId: string,
    reportId: string,
    comment: string,
    actor: AuthenticatedUserActor,
  ) {
    if (!Types.ObjectId.isValid(reportId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Report not found.');
    }
    const report = await this.driverReports.findOne({
      _id: new Types.ObjectId(reportId),
      operatorId: new Types.ObjectId(operatorId),
    }).exec();

    if (!report) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Report not found.');
    }

    const previousStatus = report.status;
    const reviewerName = (actor as any).name || 'Operator';
    const roleKeys = (await this.permissions.forActor(actor)).roleKeys;

    // Status change, event and audit row are one transaction: all three happen or none
    await this.transactions.run(async (session) => {
      const won = await this.driverReports
        .updateOne(
          { _id: report._id, status: 'SUBMITTED' },
          { $set: { status: 'RETURNED', reviewedBy: reviewerName, reviewedAt: new Date(), reviewComment: comment.trim() } },
          { session },
        )
        .exec();
      if (won.modifiedCount !== 1) {
        throw new ApiException('VALIDATION_FAILED', 'This report is not waiting for review.');
      }
      await this.outbox.record(
        {
          type: 'report.reviewed',
          aggregateType: 'driver_report',
          aggregateId: report._id.toHexString(),
          payload: {
            reportId: report._id.toHexString(),
            driverId: report.driverId ? report.driverId.toHexString() : '',
            driverName: report.driver,
            reportType: report.typeName,
            period: report.period,
            status: 'RETURNED',
            note: comment.trim(),
            operatorId,
          },
        },
        session,
      );

      await this.audit.record(
        {
          actor,
          actorRoleKeys: roleKeys,
          action: 'driver-report.returned',
          entityType: 'driver_report',
          entityId: report._id,
          before: { status: previousStatus },
          after: { status: 'RETURNED', comment: comment.trim() },
          reason: `Sent back driver report: ${report.typeName} for ${report.period} - note: ${comment}`,
        },
        session,
      );
    });

    report.status = 'RETURNED';
    report.reviewComment = comment.trim();

    return report.toObject();
  }

  async exportCsv(
    operatorId: string,
    query: ClientDriverReportQuery,
  ): Promise<{ filename: string; contentType: string; data: string }> {
    const result = await this.getReports(operatorId, { ...query, limit: 1000 });
    const rows = ['Report,Driver,Sent,Status,Files'];

    for (const r of result.items) {
      const fileCount = Object.values(r.files ?? {}).reduce((acc: number, f: any) => acc + (f?.length ?? 0), 0);
      rows.push(
        [
          csvQuote(r.typeName),
          csvQuote(r.driver),
          r.submittedAt ? new Date(r.submittedAt).toISOString() : '-',
          r.status,
          fileCount.toString(),
        ].join(','),
      );
    }

    return {
      filename: `driver-reports-${operatorId}.csv`,
      contentType: 'text/csv',
      data: rows.join('\r\n'),
    };
  }

  async getReportById(operatorId: string, id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Report not found.');
    }
    const report = await this.driverReports
      .findOne({ _id: new Types.ObjectId(id), operatorId: new Types.ObjectId(operatorId) })
      .lean<DriverReport & { _id: Types.ObjectId }>()
      .exec();
    if (!report) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Report not found.');
    }

    return {
      ...report,
      id: report._id.toHexString(),
    };
  }

  async getTripChecks(operatorId: string, query: ClientTripCheckQuery) {
    const filter: Record<string, any> = { operatorId: new Types.ObjectId(operatorId) };

    if (query.result && query.result !== 'All') {
      filter.result = query.result.toUpperCase();
    }
    if (query.kind && query.kind !== 'All') {
      filter.kind = query.kind.toUpperCase();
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

    const items = rows.map((r) => ({
      ...r,
      id: r._id.toHexString(),
    }));

    return { items, total, limit, offset };
  }

  async getTripCheckById(operatorId: string, id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip check not found.');
    }
    const check = await this.tripChecks
      .findOne({ _id: new Types.ObjectId(id), operatorId: new Types.ObjectId(operatorId) })
      .lean<TripCheck & { _id: Types.ObjectId }>()
      .exec();
    if (!check) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Trip check not found.');
    }

    return {
      ...check,
      id: check._id.toHexString(),
    };
  }
}
