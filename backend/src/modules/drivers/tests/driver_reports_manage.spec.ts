import { Types } from 'mongoose';
import { ApiException } from '../../../common/errors/api-exception';
import { DriverReportsDriverService } from '../driver_reports_driver.service';
import { DriverReportsClientManageService } from '../driver_reports_client_manage.service';

describe('DriverReports Driver & Client Services', () => {
  let driverService: DriverReportsDriverService;
  let clientService: DriverReportsClientManageService;

  let mockDriverReportsModel: any;
  let mockDriverRulesModel: any;
  let mockRuleDefaultsModel: any;
  let mockTripsModel: any;
  let mockBookingsModel: any;
  let mockTripChecksModel: any;
  let mockUsersModel: any;
  let mockOutbox: any;
  let mockAudit: any;
  let mockPermissions: any;
  let mockTransactions: any;

  const driverId = new Types.ObjectId();
  const operatorId = new Types.ObjectId();
  const actor: any = {
    userId: driverId.toHexString(),
    userType: 'DRIVER',
    name: 'Driver John',
  };

  beforeEach(() => {
    mockDriverReportsModel = {
      findOne: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      }),
      find: jest.fn(),
      create: jest.fn(),
      countDocuments: jest.fn(),
      findOneAndUpdate: jest.fn(),
      updateOne: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue({ modifiedCount: 1 }) }),
    };
    mockDriverRulesModel = {
      findOne: jest.fn(),
    };
    mockRuleDefaultsModel = {
      findOne: jest.fn(),
    };
    mockTripsModel = {
      find: jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          lean: jest.fn().mockReturnValue({
            exec: jest.fn().mockResolvedValue([]),
          }),
        }),
      }),
      findOne: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      }),
    };
    mockBookingsModel = {
      find: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      }),
    };
    mockTripChecksModel = {
      find: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      }),
    };
    mockUsersModel = {
      findById: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            _id: driverId,
            name: 'Driver John',
            operatorId,
          }),
        }),
      }),
    };
    mockOutbox = {
      record: jest.fn().mockResolvedValue(undefined),
    };
    mockAudit = {
      record: jest.fn().mockResolvedValue(undefined),
    };
    mockPermissions = {
      forActor: jest.fn().mockResolvedValue({ roleKeys: ['DRIVER'] }),
    };
    mockTransactions = {
      run: jest.fn().mockImplementation(async (fn: any) => fn({})),
    };

    driverService = new DriverReportsDriverService(
      mockDriverReportsModel,
      mockDriverRulesModel,
      mockRuleDefaultsModel,
      mockTripsModel,
      mockBookingsModel,
      mockTripChecksModel,
      mockUsersModel,
      mockOutbox,
      mockAudit,
      mockPermissions,
      mockTransactions,
    );

    clientService = new DriverReportsClientManageService(
      mockDriverReportsModel,
      mockTripChecksModel,
      mockUsersModel,
      mockOutbox,
      mockAudit,
      mockPermissions,
      mockTransactions,
    );
  });

  describe('DriverReportsDriverService', () => {
    it('submits a daily report and records outbox and audit events', async () => {
      mockDriverRulesModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      });
      mockRuleDefaultsModel.findOne.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            reports: [
              {
                id: 'daily',
                name: 'Daily trip report',
                freq: 'DAILY',
                active: true,
                fields: [{ id: 'incident', label: 'Any incident today?', type: 'yesno', required: true }],
              },
            ],
          }),
        }),
      });

      const savedReportDoc: any = {
        _id: new Types.ObjectId(),
        driverId,
        driver: 'Driver John',
        operatorId,
        typeId: 'daily',
        typeName: 'Daily trip report',
        period: '2026-11-06',
        status: 'SUBMITTED',
        toObject: function () {
          return this;
        },
      };

      mockDriverReportsModel.findOneAndUpdate.mockReturnValue({
        exec: jest.fn().mockResolvedValue(savedReportDoc),
      });

      const res = await driverService.createOrUpdateReport(
        driverId.toHexString(),
        actor,
        {
          typeId: 'daily',
          period: '2026-11-06',
          submit: true,
          answers: { fuelLiters: 45, expenses: 200, incident: 'No' },
          files: {},
        },
      );

      expect(res).toBeDefined();
      expect(res.status).toBe('SUBMITTED');
      expect(mockOutbox.record).toHaveBeenCalled();
      expect(mockAudit.record).toHaveBeenCalled();
    });
  });

  describe('DriverReportsDriverService rules', () => {
    const rulesWith = (reports: any[]) => {
      mockDriverRulesModel.findOne.mockReturnValue({ lean: () => ({ exec: () => Promise.resolve(null) }) });
      mockRuleDefaultsModel.findOne.mockReturnValue({ lean: () => ({ exec: () => Promise.resolve({ reports }) }) });
    };
    const daily = { id: 'daily', name: 'Daily', freq: 'DAILY', active: true, fields: [{ id: 'incident', label: 'Any incident today?', type: 'yesno', required: true }] };

    it('refuses a report type that is not on the company list', async () => {
      rulesWith([daily]);
      await expect(
        driverService.createOrUpdateReport(driverId.toHexString(), actor, { typeId: 'made-up', period: '2026-11-06', submit: true, answers: {}, files: {} }),
      ).rejects.toThrow("This report is not on your company's list.");
    });

    it('asks for a required answer when sending', async () => {
      rulesWith([daily]);
      await expect(
        driverService.createOrUpdateReport(driverId.toHexString(), actor, { typeId: 'daily', period: '2026-11-06', submit: true, answers: {}, files: {} }),
      ).rejects.toThrow('Please answer: Any incident today?');
    });

    it('refuses a bad or future date', async () => {
      rulesWith([daily]);
      await expect(
        driverService.createOrUpdateReport(driverId.toHexString(), actor, { typeId: 'daily', period: 'tomorrow', submit: false, answers: {}, files: {} }),
      ).rejects.toThrow('The report date is not valid.');
      await expect(
        driverService.createOrUpdateReport(driverId.toHexString(), actor, { typeId: 'daily', period: '2999-01-01', submit: false, answers: {}, files: {} }),
      ).rejects.toThrow('has not come yet');
    });

    it('does not let the driver change a report that is sent or approved', async () => {
      rulesWith([daily]);
      for (const status of ['SUBMITTED', 'APPROVED']) {
        mockDriverReportsModel.findOne.mockReturnValue({ exec: () => Promise.resolve({ status }) });
        await expect(
          driverService.createOrUpdateReport(driverId.toHexString(), actor, { typeId: 'daily', period: '2026-11-06', submit: false, answers: {}, files: {} }),
        ).rejects.toThrow(/already sent|cannot be changed/);
      }
    });
  });

  describe('DriverReportsClientManageService', () => {
    it('approves a report and writes audit log', async () => {
      const reportId = new Types.ObjectId();
      const reportDoc: any = {
        _id: reportId,
        operatorId,
        driverId,
        driver: 'Driver John',
        typeName: 'Daily trip report',
        period: '2026-11-06',
        status: 'SUBMITTED',
        save: jest.fn().mockResolvedValue(true),
        toObject: function () {
          return this;
        },
      };

      mockDriverReportsModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(reportDoc),
      });

      const clientActor: any = {
        userId: new Types.ObjectId().toHexString(),
        userType: 'OPERATOR_STAFF',
        operatorId: operatorId.toHexString(),
        name: 'Operator Admin',
      };

      const res = await clientService.approveReport(
        operatorId.toHexString(),
        reportId.toHexString(),
        clientActor,
      );

      expect(res.status).toBe('APPROVED');
      expect(mockOutbox.record).toHaveBeenCalled();
      expect(mockAudit.record).toHaveBeenCalled();
    });

    it('returns a report with note and writes audit log', async () => {
      const reportId = new Types.ObjectId();
      const reportDoc: any = {
        _id: reportId,
        operatorId,
        driverId,
        driver: 'Driver John',
        typeName: 'Daily trip report',
        period: '2026-11-06',
        status: 'SUBMITTED',
        save: jest.fn().mockResolvedValue(true),
        toObject: function () {
          return this;
        },
      };

      mockDriverReportsModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(reportDoc),
      });

      const clientActor: any = {
        userId: new Types.ObjectId().toHexString(),
        userType: 'OPERATOR_STAFF',
        operatorId: operatorId.toHexString(),
        name: 'Operator Admin',
      };

      const res = await clientService.returnReport(
        operatorId.toHexString(),
        reportId.toHexString(),
        'Fuel receipt missing',
        clientActor,
      );

      expect(res.status).toBe('RETURNED');
      expect(mockOutbox.record).toHaveBeenCalled();
      expect(mockAudit.record).toHaveBeenCalled();
    });
    it('refuses to approve or send back a report that is not waiting for review', async () => {
      const reportId = new Types.ObjectId();
      const reportDoc: any = { _id: reportId, operatorId, driverId, driver: 'D', typeName: 'Daily', period: '2026-11-06', status: 'APPROVED', save: jest.fn() };
      mockDriverReportsModel.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(reportDoc) });
      mockDriverReportsModel.updateOne.mockReturnValue({ exec: jest.fn().mockResolvedValue({ modifiedCount: 0 }) });
      const clientActor: any = { userId: new Types.ObjectId().toHexString(), userType: 'OPERATOR_STAFF', operatorId: operatorId.toHexString(), name: 'Op' };
      await expect(clientService.approveReport(operatorId.toHexString(), reportId.toHexString(), clientActor)).rejects.toThrow('not waiting for review');
      await expect(clientService.returnReport(operatorId.toHexString(), reportId.toHexString(), 'x', clientActor)).rejects.toThrow('not waiting for review');
      expect(mockOutbox.record).not.toHaveBeenCalled();
      expect(mockAudit.record).not.toHaveBeenCalled();
    });

    describe('atomic approve / send back (round 2, item 2)', () => {
      const clientActor: any = { userId: new Types.ObjectId().toHexString(), userType: 'OPERATOR_STAFF', operatorId: operatorId.toHexString(), name: 'Op' };
      const makeReport = () => {
        const reportId = new Types.ObjectId();
        const doc: any = { _id: reportId, operatorId, driverId, driver: 'D', typeName: 'Daily', period: '2026-11-06', status: 'SUBMITTED', toObject() { return this; } };
        mockDriverReportsModel.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(doc) });
        return doc;
      };
      // A transaction stand-in that, like Mongo, throws away the writes of a failed unit of work
      let stored: { status: string };
      let session: object;
      beforeEach(() => {
        stored = { status: 'SUBMITTED' };
        session = { id: 'tx' };
        mockDriverReportsModel.updateOne.mockImplementation((filter: any, update: any, opts: any) => ({
          exec: async () => {
            if (!opts?.session) {
              // outside a transaction: the write would be permanent
              if (stored.status === filter.status) stored = { status: update.$set.status };
              return { modifiedCount: 1 };
            }
            return { modifiedCount: stored.status === filter.status ? 1 : 0 };
          },
        }));
        // Mongo serialises two writers of the same document: the loser sees the winner's state
        let queue: Promise<unknown> = Promise.resolve();
        mockTransactions.run.mockImplementation((fn: any) => {
          const turn = queue.then(() => runOne(fn), () => runOne(fn));
          queue = turn.catch(() => undefined);
          return turn;
        });
        const runOne = async (fn: any) => {
          const before = { ...stored };
          const pending = { ...stored };
          mockDriverReportsModel.updateOne.mockImplementation((filter: any, update: any, opts: any) => ({
            exec: async () => {
              expect(opts?.session).toBe(session);
              if (pending.status !== filter.status) return { modifiedCount: 0 };
              pending.status = update.$set.status;
              return { modifiedCount: 1 };
            },
          }));
          try {
            const out = await fn(session);
            stored = pending;
            return out;
          } catch (e) {
            stored = before;
            throw e;
          }
        };
      });

      it('approve: a failing audit write leaves the report SUBMITTED and retryable', async () => {
        const doc = makeReport();
        mockAudit.record.mockRejectedValueOnce(new Error('audit down'));
        await expect(clientService.approveReport(operatorId.toHexString(), doc._id.toHexString(), clientActor)).rejects.toThrow('audit down');
        expect(stored.status).toBe('SUBMITTED');
        const retry = await clientService.approveReport(operatorId.toHexString(), doc._id.toHexString(), clientActor);
        expect(retry.status).toBe('APPROVED');
        expect(stored.status).toBe('APPROVED');
      });

      it('approve: a failing outbox write leaves the report SUBMITTED', async () => {
        const doc = makeReport();
        mockOutbox.record.mockRejectedValueOnce(new Error('outbox down'));
        await expect(clientService.approveReport(operatorId.toHexString(), doc._id.toHexString(), clientActor)).rejects.toThrow('outbox down');
        expect(stored.status).toBe('SUBMITTED');
      });

      it('send back: a failing audit or outbox write leaves the report SUBMITTED and retryable', async () => {
        const doc = makeReport();
        mockAudit.record.mockRejectedValueOnce(new Error('audit down'));
        await expect(clientService.returnReport(operatorId.toHexString(), doc._id.toHexString(), 'note', clientActor)).rejects.toThrow('audit down');
        expect(stored.status).toBe('SUBMITTED');
        mockOutbox.record.mockRejectedValueOnce(new Error('outbox down'));
        await expect(clientService.returnReport(operatorId.toHexString(), doc._id.toHexString(), 'note', clientActor)).rejects.toThrow('outbox down');
        expect(stored.status).toBe('SUBMITTED');
        const retry = await clientService.returnReport(operatorId.toHexString(), doc._id.toHexString(), 'note', clientActor);
        expect(retry.status).toBe('RETURNED');
        expect(stored.status).toBe('RETURNED');
      });

      it('double approve: exactly one winner and one audit row', async () => {
        const doc = makeReport();
        const results = await Promise.allSettled([
          clientService.approveReport(operatorId.toHexString(), doc._id.toHexString(), clientActor),
          clientService.approveReport(operatorId.toHexString(), doc._id.toHexString(), clientActor),
        ]);
        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        expect(mockAudit.record).toHaveBeenCalledTimes(1);
      });
    });
  });
});

describe('csvQuote', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { csvQuote } = require('../driver_csv');
  it('keeps a plain name and doubles quotes', () => {
    expect(csvQuote('Ravi "RK" Kumar')).toBe('"Ravi ""RK"" Kumar"');
  });
  it('makes a formula safe', () => {
    expect(csvQuote('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvQuote(undefined)).toBe('""');
  });
});
