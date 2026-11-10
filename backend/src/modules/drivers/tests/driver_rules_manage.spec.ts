import { Types } from 'mongoose';
import { ApiException } from '../../../common/errors/api-exception';
import { DriverRulesAdminManageService } from '../driver_rules_admin_manage.service';
import { DriverRulesClientManageService } from '../driver_rules_client_manage.service';
import { DEFAULT_PRE_ITEMS, DEFAULT_END_ITEMS, DEFAULT_REPORTS } from '../schemas/rule-item.types';

describe('DriverRules Admin & Client Services', () => {
  let adminService: DriverRulesAdminManageService;
  let clientService: DriverRulesClientManageService;

  let mockDefaultsModel: any;
  let mockRulesModel: any;
  let mockOperatorsModel: any;
  let mockAudit: any;
  let mockPermissions: any;
  let mockTransactions: any;

  const actor: any = {
    userId: new Types.ObjectId().toHexString(),
    userType: 'STAFF',
    name: 'Admin User',
  };

  beforeEach(() => {
    mockDefaultsModel = {
      findOne: jest.fn(),
      create: jest.fn(),
      countDocuments: jest.fn(),
    };
    mockRulesModel = {
      findOne: jest.fn(),
      find: jest.fn(),
      updateMany: jest.fn(),
      create: jest.fn(),
      countDocuments: jest.fn(),
    };
    mockOperatorsModel = {
      find: jest.fn(),
    };
    mockAudit = {
      record: jest.fn().mockResolvedValue(undefined),
    };
    mockPermissions = {
      forActor: jest.fn().mockResolvedValue({ roleKeys: ['OPERATOR_ADMIN'] }),
    };
    mockTransactions = {
      run: jest.fn().mockImplementation(async (fn: any) => fn({})),
    };

    adminService = new DriverRulesAdminManageService(
      mockDefaultsModel,
      mockRulesModel,
      mockOperatorsModel,
      mockAudit,
      mockPermissions,
      mockTransactions,
    );

    clientService = new DriverRulesClientManageService(
      mockRulesModel,
      mockDefaultsModel,
      mockAudit,
      mockPermissions,
      mockTransactions,
    );
  });

  describe('Admin DriverRules', () => {
    it('prevents removing a locked minimum item', async () => {
      const doc: any = {
        _id: new Types.ObjectId(),
        pre: [
          { id: 'licence', label: 'Driver Licence', locked: true, level: 'BLOCK', isAuto: true },
        ],
        save: jest.fn(),
        markModified: jest.fn(),
        toObject: function () {
          return this;
        },
      };
      mockDefaultsModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(doc),
      });

      await expect(
        adminService.deleteItem('pre', 'licence', actor),
      ).rejects.toThrow(ApiException);
    });

    describe('locked minimum on the Abra defaults (round 2, item 1)', () => {
      let doc: any;
      beforeEach(() => {
        doc = {
          _id: new Types.ObjectId(),
          pre: [
            { id: 'licence_valid', label: 'Licence valid', locked: true, active: true, level: 'BLOCK' },
            { id: 'bus_docs_valid', label: 'Bus papers valid', locked: true, active: true, level: 'BLOCK' },
            { id: 'extra', label: 'Extra', locked: false, active: true, level: 'WARN' },
          ],
          end: [],
          save: jest.fn().mockResolvedValue(true),
          markModified: jest.fn(),
          toObject() { return this; },
        };
        mockDefaultsModel.findOne.mockReturnValue({ exec: jest.fn().mockResolvedValue(doc) });
      });

      it('refuses switching a locked item off through updateItem', async () => {
        await expect(adminService.updateItem('pre', 'licence_valid', { active: false } as any, actor)).rejects.toThrow('cannot be turned off');
        expect(doc.pre[0].active).toBe(true);
        expect(doc.save).not.toHaveBeenCalled();
      });

      it('refuses unlocking a locked item', async () => {
        await expect(adminService.updateItem('pre', 'bus_docs_valid', { locked: false } as any, actor)).rejects.toThrow('cannot be unlocked');
        expect(doc.pre[1].locked).toBe(true);
        expect(doc.save).not.toHaveBeenCalled();
      });

      it('refuses the toggle path and the delete path for a locked item, with no "unlock it first" hint', async () => {
        await expect(adminService.toggleItemActive('pre', 'licence_valid', actor)).rejects.toThrow(/cannot be turned off\.$/);
        await expect(adminService.deleteItem('pre', 'bus_docs_valid', actor)).rejects.toThrow('cannot be removed');
        expect(doc.pre).toHaveLength(3);
      });

      it('still lets staff edit the wording, keep it on, and manage unlocked items', async () => {
        await adminService.updateItem('pre', 'licence_valid', { label: 'Licence is valid', active: true, locked: true } as any, actor);
        expect(doc.pre[0].label).toBe('Licence is valid');
        await adminService.updateItem('pre', 'extra', { active: false } as any, actor);
        expect(doc.pre[2].active).toBe(false);
        await adminService.deleteItem('pre', 'extra', actor);
        expect(doc.pre.map((i: any) => i.id)).toEqual(['licence_valid', 'bus_docs_valid']);
      });

      it('gives every rule item added in one tick its own id (admin and operator services)', async () => {
        const ids = new Set<string>();
        for (let i = 0; i < 200; i++) {
          await adminService.addItem({ kind: 'pre', label: `Rule ${i}`, type: 'yesno', level: 'WARN', scope: 'ALL' } as any, actor);
        }
        for (const it of doc.pre) ids.add(it.id);
        expect(ids.size).toBe(203);
      });
    });

    it('pushes locked minimum items to all operator rules', async () => {
      const defaultsDoc: any = {
        pre: [
          { id: 'licence', label: 'Driver Licence', locked: true, level: 'BLOCK', isAuto: true },
          { id: 'custom', label: 'Custom', locked: false, level: 'WARN', isAuto: false },
        ],
        end: [
          { id: 'fuel', label: 'Fuel level', locked: true, level: 'BLOCK', isAuto: false },
        ],
        toObject: function () {
          return this;
        },
      };
      mockDefaultsModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(defaultsDoc),
      });

      const opId = new Types.ObjectId();
      mockOperatorsModel.find.mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([{ _id: opId }]),
        }),
      });

      const opDoc: any = {
        operatorId: opId,
        pre: [],
        end: [],
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
      };
      mockRulesModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(opDoc),
      });

      const res = await adminService.pushMinimum(actor);
      expect(res.added).toBe(2);
      expect(opDoc.pre.length).toBe(1);
      expect(opDoc.pre[0].id).toBe('licence');
      expect(opDoc.end.length).toBe(1);
      expect(opDoc.end[0].id).toBe('fuel');
      expect(mockAudit.record).toHaveBeenCalled();
    });
  });

  describe('Client DriverRules', () => {
    it('prevents operator from removing a locked minimum item', async () => {
      const opId = new Types.ObjectId().toHexString();
      const doc: any = {
        _id: new Types.ObjectId(),
        operatorId: new Types.ObjectId(opId),
        pre: [
          { id: 'bus_docs', label: 'Bus Papers', locked: true, level: 'BLOCK', isAuto: true },
        ],
        save: jest.fn(),
        markModified: jest.fn(),
        toObject: function () {
          return this;
        },
      };
      mockRulesModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(doc),
      });

      await expect(
        clientService.deleteItem(opId, 'pre', 'bus_docs', actor),
      ).rejects.toThrow(ApiException);
    });

    it('resets rules to Abra defaults for operator', async () => {
      const opId = new Types.ObjectId().toHexString();
      const defaultsDoc: any = {
        pre: DEFAULT_PRE_ITEMS,
        end: DEFAULT_END_ITEMS,
        reports: DEFAULT_REPORTS,
        toObject: function () {
          return this;
        },
      };
      mockDefaultsModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(defaultsDoc),
      });

      const opDoc: any = {
        _id: new Types.ObjectId(),
        operatorId: new Types.ObjectId(opId),
        pre: [],
        end: [],
        reports: [],
        save: jest.fn().mockResolvedValue(true),
        markModified: jest.fn(),
        toObject: function () {
          return this;
        },
      };
      mockRulesModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(opDoc),
      });

      const res = await clientService.resetToDefaults(opId, actor);
      expect(res).toBeDefined();
      expect(opDoc.pre.length).toBe(DEFAULT_PRE_ITEMS.length);
      expect(mockAudit.record).toHaveBeenCalled();
    });
  });
});
