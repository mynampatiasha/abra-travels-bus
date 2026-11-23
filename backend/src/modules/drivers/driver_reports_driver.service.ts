import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { TransactionRunner } from '../../database/transaction-runner.service';
import { OutboxService } from '../../events/outbox.service';
import { AuditLogService } from '../audit-logs/services/audit-log.service';
import { BOOKING_MODEL, type BookingRow } from '../bookings/bookings_customer.service';
import { EffectivePermissionsService } from '../rbac/services/effective-permissions.service';
import { TRIP_MODEL, type Trip } from '../trips/schemas/trip.schema';
import { USER_MODEL, type User } from '../users/schemas/user.schema';
import { computeDriverSnapshot, parsePeriodDates } from './driver_reports_snapshot';
import { type SubmitReportDto } from './dto/driver_rules.dto';
import { DRIVER_REPORT_MODEL, type DriverReport } from './schemas/driver-report.schema';
import { DRIVER_RULE_MODEL, type DriverRule } from './schemas/driver-rule.schema';
import { RULE_DEFAULT_MODEL, type RuleDefault } from './schemas/rule-default.schema';
import { DEFAULT_REPORTS, type ReportType } from './schemas/rule-item.types';
import { TRIP_CHECK_MODEL, type TripCheck } from './schemas/trip-check.schema';
import { crewIdsOfUser, crewTripFilter } from './driver_identity';

@Injectable()
export class DriverReportsDriverService {
  constructor(
    @InjectModel(DRIVER_REPORT_MODEL) private readonly driverReports: Model<DriverReport>,
    @InjectModel(DRIVER_RULE_MODEL) private readonly driverRules: Model<DriverRule>,
    @InjectModel(RULE_DEFAULT_MODEL) private readonly ruleDefaults: Model<RuleDefault>,
    @InjectModel(TRIP_MODEL) private readonly trips: Model<Trip>,
    @InjectModel(BOOKING_MODEL) private readonly bookings: Model<BookingRow>,
    @InjectModel(TRIP_CHECK_MODEL) private readonly tripChecks: Model<TripCheck>,
    @InjectModel(USER_MODEL) private readonly users: Model<User>,
    private readonly outbox: OutboxService,
    private readonly audit: AuditLogService,
    private readonly permissions: EffectivePermissionsService,
    private readonly transactions: TransactionRunner,
  ) {}

  private async getDriverContext(driverId: string): Promise<{ driver: User & { _id: Types.ObjectId }; operatorId: Types.ObjectId }> {
    if (!Types.ObjectId.isValid(driverId)) {
      throw new ApiException('PERMISSION_DENIED', 'Invalid driver ID.');
    }
    const dOid = new Types.ObjectId(driverId);
    const driver = await this.users.findById(dOid).lean<User & { _id: Types.ObjectId }>().exec();
    if (!driver) {
      throw new ApiException('PERMISSION_DENIED', 'Driver user not found.');
    }

    let operatorId = driver.operatorId;
    if (!operatorId) {
      const trip = await this.trips
        .findOne(crewTripFilter(await crewIdsOfUser(this.trips.db, dOid)))
        .lean<Trip>()
        .exec();
      if (trip?.operatorId) {
        operatorId = trip.operatorId;
      }
    }

    return {
      driver,
      operatorId: operatorId ?? new Types.ObjectId(),
    };
  }

  private async getReportTypes(operatorId?: Types.ObjectId): Promise<ReportType[]> {
    if (operatorId) {
      const opRules = await this.driverRules.findOne({ operatorId }).lean<DriverRule>().exec();
      if (opRules && opRules.reports && opRules.reports.length) {
        return opRules.reports;
      }
    }
    const def = await this.ruleDefaults.findOne().lean<RuleDefault>().exec();
    return def?.reports ?? DEFAULT_REPORTS;
  }

  /** The report types this driver's company asks for (daily, weekly and the "when it happens" ones). */
  async getReportTypesFor(driverId: string) {
    const { operatorId } = await this.getDriverContext(driverId);
    const types = await this.getReportTypes(operatorId);
    return types.filter((r) => r.active);
  }

  async getDueReports(driverId: string) {
    const { driver, operatorId } = await this.getDriverContext(driverId);
    const driverName = driver.name || driver.email || 'Driver';

    const reportTypes = await this.getReportTypes(operatorId);
    const now = new Date();

    const dueList: Array<{
      key: string;
      type: ReportType;
      period: string;
      label: string;
      due: Date;
      report: DriverReport | null;
      state: 'DUE' | 'OVERDUE' | 'SUBMITTED' | 'APPROVED' | 'RETURNED' | 'DRAFT';
    }> = [];

    const pastDays = new Date(now.getTime() - 7 * 86_400_000);
    const myIds = await crewIdsOfUser(this.trips.db, driver._id);
    const driverTrips = await this.trips
      .find({
        $or: [{ driverId: { $in: myIds } }, { driver: driverName }],
        status: { $nin: ['CANCELLED', 'DRAFT'] },
        departureAt: { $gte: pastDays, $lte: now },
      })
      .lean<Trip[]>()
      .exec();

    const existingReports = await this.driverReports
      .find({
        $or: [{ driverId: driver._id }, { driver: driverName }],
      })
      .lean<DriverReport[]>()
      .exec();

    const findExisting = (typeId: string, period: string) =>
      existingReports.find((r) => r.typeId === typeId && r.period === period);

    for (const rt of reportTypes.filter((r) => r.active && r.freq === 'DAILY')) {
      for (let k = 0; k <= 3; k++) {
        const day = new Date(now.getTime() - k * 86_400_000);
        const ds = day.toISOString().slice(0, 10);
        const hadTrip = driverTrips.some((t) => t.departureAt && new Date(t.departureAt).toISOString().slice(0, 10) === ds);
        if (!hadTrip && k > 0) continue;

        const dueHour = parseInt((rt.dueTime || '22:00').split(':')[0] || '22', 10);
        const dueMin = parseInt((rt.dueTime || '22:00').split(':')[1] || '0', 10);
        const due = new Date(`${ds}T${String(dueHour).padStart(2, '0')}:${String(dueMin).padStart(2, '0')}:00.000Z`);
        const rep = findExisting(rt.id, ds);
        const isLate = now.getTime() > due.getTime();

        const state: any = rep ? rep.status : isLate ? 'OVERDUE' : 'DUE';
        dueList.push({
          key: `${rt.id}|${ds}`,
          type: rt,
          period: ds,
          label: day.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }),
          due,
          report: rep ?? null,
          state,
        });
      }
    }

    for (const rt of reportTypes.filter((r) => r.active && r.freq === 'WEEKLY')) {
      for (let k = 0; k <= 1; k++) {
        const wkDate = new Date(now.getTime() - k * 7 * 86_400_000);
        const dayOfWeek = (wkDate.getDay() + 6) % 7;
        const weekStart = new Date(wkDate);
        weekStart.setDate(wkDate.getDate() - dayOfWeek);
        const weekKey = weekStart.toISOString().slice(0, 10);

        const rep = findExisting(rt.id, weekKey);
        const due = new Date(weekStart.getTime() + 6 * 86_400_000 + 20 * 3600000);
        const isLate = now.getTime() > due.getTime();

        const state: any = rep ? rep.status : isLate ? 'OVERDUE' : 'DUE';
        dueList.push({
          key: `${rt.id}|${weekKey}`,
          type: rt,
          period: weekKey,
          label: `Week of ${weekStart.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`,
          due,
          report: rep ?? null,
          state,
        });
      }
    }

    const dueCount = dueList.filter((x) => x.state === 'DUE' || x.state === 'OVERDUE' || x.state === 'RETURNED').length;
    const overdueCount = dueList.filter((x) => x.state === 'OVERDUE').length;

    return {
      dueCount,
      overdueCount,
      dueList,
    };
  }

  async getReportPreview(driverId: string, typeId: string, period: string) {
    const { driver, operatorId } = await this.getDriverContext(driverId);
    const driverName = driver.name || driver.email || 'Driver';

    const reportTypes = await this.getReportTypes(operatorId);
    const rt = reportTypes.find((r) => r.id === typeId) ?? {
      id: typeId,
      name: typeId === 'daily' ? 'Daily report' : typeId === 'weekly' ? 'Weekly report' : 'Report',
      freq: typeId === 'weekly' ? 'WEEKLY' : 'DAILY',
      fields: [],
      active: true,
    };

    const isWeekly = rt.freq === 'WEEKLY';
    const snapshot = await computeDriverSnapshot({
      operatorId,
      driverId: driver._id,
      driverName,
      isWeekly,
      period,
      tripsModel: this.trips,
      bookingsModel: this.bookings,
      tripChecksModel: this.tripChecks,
    });

    const autoValues: Record<string, string> = {
      trips: `${snapshot.totals.done} of ${snapshot.totals.trips} trips completed`,
      km: `${snapshot.totals.km} km · about ${snapshot.totals.hours} hours driving`,
      pax: `${snapshot.totals.pax} passengers in ${snapshot.totals.bookings} bookings`,
      noshow: `${snapshot.totals.noshow} bookings`,
      delays: snapshot.totals.delays ? `${snapshot.totals.delays} delayed, ${snapshot.totals.delayMin} min in total` : 'None',
      ontime: snapshot.totals.onTime !== null ? `${snapshot.totals.onTime}% of trips on time` : 'No trip has run yet',
      sos: snapshot.totals.sos ? `${snapshot.totals.sos} SOS alerts` : 'None',
      checks: snapshot.totals.warn ? `${snapshot.totals.warn} checklist(s) with warnings` : 'All checklists clear',
      week: `${snapshot.totals.done} of ${snapshot.totals.trips} trips, ${snapshot.totals.km} km, ${snapshot.totals.pax} passengers`,
    };

    const questionsWithValues = (rt.fields ?? []).map((f) => ({
      ...f,
      computedValue: f.type === 'auto' && f.auto ? (autoValues[f.auto] ?? '') : undefined,
    }));

    return {
      type: rt,
      period,
      snapshot,
      questions: questionsWithValues,
    };
  }

  async createOrUpdateReport(
    driverId: string,
    actor: AuthenticatedUserActor,
    dto: SubmitReportDto,
    reportId?: string,
  ) {
    const { driver, operatorId } = await this.getDriverContext(driverId);
    const driverName = driver.name || driver.email || 'Driver';

    // PATCH /driver/reports/:id: the id must be one of this driver's own reports, and a saved
    // report keeps its type and date (they are what makes it unique).
    if (reportId !== undefined) {
      const own = Types.ObjectId.isValid(reportId)
        ? await this.driverReports
            .findOne({ _id: new Types.ObjectId(reportId), operatorId, driverId: driver._id })
            .lean<{ typeId: string; period: string }>()
            .exec()
        : null;
      if (!own) {
        throw new ApiException('RESOURCE_NOT_FOUND', 'Report not found.');
      }
      if (own.typeId !== dto.typeId || own.period !== dto.period) {
        throw new ApiException('VALIDATION_FAILED', 'The report type and date of a saved report cannot be changed.');
      }
    }

    const reportTypes = await this.getReportTypes(operatorId);
    const rt = reportTypes.find((r) => r.id === dto.typeId && r.active);
    if (!rt) {
      throw new ApiException('VALIDATION_FAILED', "This report is not on your company's list.");
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.period) || Number.isNaN(Date.parse(dto.period))) {
      throw new ApiException('VALIDATION_FAILED', 'The report date is not valid.');
    }
    if (new Date(`${dto.period}T00:00:00.000Z`).getTime() > Date.now() + 86_400_000) {
      throw new ApiException('VALIDATION_FAILED', 'You cannot send a report for a day that has not come yet.');
    }
    if (dto.submit) {
      const missing = (rt.fields ?? []).find((f) => {
        if (!f.required || f.type === 'auto') return false;
        if (f.type === 'photo' || f.type === 'file') return !(dto.files[f.id]?.length);
        const v = dto.answers[f.id];
        return v === undefined || v === null || String(v).trim() === '';
      });
      if (missing) {
        throw new ApiException('VALIDATION_FAILED', `Please answer: ${missing.label}`);
      }
    }

    const isWeekly = rt.freq === 'WEEKLY';
    const isEvent = rt.freq === 'EVENT';
    let snapshot = null;

    if (dto.submit && !isEvent) {
      snapshot = await computeDriverSnapshot({
        operatorId,
        driverId: driver._id,
        driverName,
        isWeekly,
        period: dto.period,
        tripsModel: this.trips,
        bookingsModel: this.bookings,
        tripChecksModel: this.tripChecks,
      });
    }

    const now = new Date();
    const { end: dueAt } = parsePeriodDates(dto.period, isWeekly);
    const isLate = now.getTime() > dueAt.getTime();

    const existing = await this.driverReports.findOne({
      operatorId,
      driverId: driver._id,
      typeId: dto.typeId,
      period: dto.period,
    }).exec();

    if (existing && (existing.status === 'SUBMITTED' || existing.status === 'APPROVED')) {
      throw new ApiException(
        'VALIDATION_FAILED',
        existing.status === 'APPROVED'
          ? 'This report was approved by your company and cannot be changed.'
          : 'This report was already sent. Wait for your company to approve it or send it back.',
      );
    }
    const wasReturned = existing?.status === 'RETURNED';
    const status = dto.submit ? 'SUBMITTED' : 'DRAFT';

    const saved = await this.driverReports.findOneAndUpdate(
      {
        operatorId,
        driverId: driver._id,
        typeId: dto.typeId,
        period: dto.period,
      },
      {
        operatorId,
        driverId: driver._id,
        driver: driverName,
        typeId: dto.typeId,
        typeName: rt.name,
        period: dto.period,
        status,
        answers: dto.answers,
        files: dto.files,
        ...(snapshot ? { snapshot } : {}),
        dueAt,
        ...(dto.submit ? { submittedAt: now, late: isLate } : {}),
      },
      { upsert: true, returnDocument: 'after' },
    ).exec();

    if (dto.submit) {
      const eventType = wasReturned ? 'report.resubmitted' : 'report.submitted';
      const roleKeys = (await this.permissions.forActor(actor)).roleKeys;

      await this.transactions.run(async (session) => {
        await this.outbox.record(
          {
            type: eventType,
            aggregateType: 'driver_report',
            aggregateId: saved._id.toHexString(),
            payload: {
              reportId: saved._id.toHexString(),
              driverId: driver._id.toHexString(),
              driverName,
              reportType: rt.name,
              period: dto.period,
              late: isLate,
              operatorId: operatorId.toHexString(),
            },
          },
          session,
        );

        await this.audit.record(
          {
            actor,
            actorRoleKeys: roleKeys,
            action: 'driver-report.submitted',
            entityType: 'driver_report',
            entityId: saved._id,
            before: {},
            after: { status, period: dto.period },
            reason: `Driver submitted ${rt.name} for ${dto.period}`,
          },
          session,
        );
      });
    }

    return saved.toObject();
  }

  async sendReport(
    driverId: string,
    reportId: string,
    _actor: AuthenticatedUserActor,
  ) {
    if (!Types.ObjectId.isValid(reportId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Report not found.');
    }
    const report = await this.driverReports.findOne({
      _id: new Types.ObjectId(reportId),
      driverId: new Types.ObjectId(driverId),
    }).exec();

    if (!report) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Report not found.');
    }

    if (report.status === 'SUBMITTED' || report.status === 'APPROVED') {
      throw new ApiException('VALIDATION_FAILED', 'This report was already sent.');
    }
    const wasReturned = report.status === 'RETURNED';
    const now = new Date();
    const isLate = report.dueAt ? now.getTime() > new Date(report.dueAt).getTime() : false;

    if (!report.snapshot && report.typeId !== 'incident' && report.typeId !== 'defect' && report.typeId !== 'expense') {
      report.snapshot = await computeDriverSnapshot({
        operatorId: report.operatorId,
        driverId: report.driverId,
        driverName: report.driver,
        isWeekly: report.typeId === 'weekly',
        period: report.period,
        tripsModel: this.trips,
        bookingsModel: this.bookings,
        tripChecksModel: this.tripChecks,
      });
    }

    report.status = 'SUBMITTED';
    report.submittedAt = now;
    report.late = isLate;
    await report.save();

    const eventType = wasReturned ? 'report.resubmitted' : 'report.submitted';

    await this.transactions.run(async (session) => {
      await this.outbox.record(
        {
          type: eventType,
          aggregateType: 'driver_report',
          aggregateId: report._id.toHexString(),
          payload: {
            reportId: report._id.toHexString(),
            driverId,
            driverName: report.driver,
            reportType: report.typeName,
            period: report.period,
            late: isLate,
            operatorId: report.operatorId ? report.operatorId.toHexString() : '',
          },
        },
        session,
      );
    });

    return report.toObject();
  }

  async getMyReports(driverId: string) {
    if (!Types.ObjectId.isValid(driverId)) {
      return [];
    }
    const dOid = new Types.ObjectId(driverId);
    const rows = await this.driverReports
      .find({ driverId: dOid })
      .sort({ submittedAt: -1, createdAt: -1 })
      .lean<(DriverReport & { _id: Types.ObjectId })[]>()
      .exec();

    return rows.map((r) => ({
      ...r,
      id: r._id.toHexString(),
    }));
  }

  async getMyReportById(driverId: string, id: string) {
    if (!Types.ObjectId.isValid(id) || !Types.ObjectId.isValid(driverId)) {
      throw new ApiException('RESOURCE_NOT_FOUND', 'Report not found.');
    }
    const report = await this.driverReports
      .findOne({ _id: new Types.ObjectId(id), driverId: new Types.ObjectId(driverId) })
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
}
