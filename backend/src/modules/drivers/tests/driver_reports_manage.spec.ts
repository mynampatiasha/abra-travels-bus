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
