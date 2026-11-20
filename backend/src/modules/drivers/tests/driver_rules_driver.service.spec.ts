import { Types } from 'mongoose';
import { ApiException } from '../../../common/errors/api-exception';
import { DriverRulesDriverService } from '../driver_rules_driver.service';

// The service saves a PRE check with one update-with-pipeline; its last stage sets every field as a $literal
const pipelineFields = (update: any) =>
  Object.fromEntries(Object.entries(update[update.length - 1].$set).map(([k, v]: [string, any]) => [k, v.$literal]));

describe('DriverRulesDriverService', () => {
  let service: DriverRulesDriverService;

  let mockTripsModel: any;
  let mockDriverRulesModel: any;
  let mockRuleDefaultsModel: any;
  let mockTripChecksModel: any;
  let mockBookingsModel: any;
  let mockConnection: any;
  let mockOutbox: any;
  let mockAudit: any;
  let mockPermissions: any;
  let mockTripOperations: any;
  let mockTransactions: any;
  let storedChecks: any[];
  let tripDoc: any;

  const tripId = new Types.ObjectId();
  const driverId = new Types.ObjectId();
  const operatorId = new Types.ObjectId();

  const actor: any = {
    userId: driverId.toHexString(),
    userType: 'DRIVER',
    name: 'Driver Alex',
  };

  beforeEach(() => {
    tripDoc = {
      _id: tripId,
      driverId,
      operatorId,
      bus: { registrationNumber: 'KL-01-AB-1234' },
      route: 'Route 1',
      status: 'SCHEDULED',
    };
    mockTripsModel = {
      findById: jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(tripDoc),
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(tripDoc),
        }),
      }),
    };
    mockDriverRulesModel = {
      findOne: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      }),
    };
    mockRuleDefaultsModel = {
      findOne: jest.fn().mockReturnValue({
        lean: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue({
            pre: [
              { id: 'tyres', label: 'Tyres condition', level: 'BLOCK', active: true, scope: 'ALL', type: 'yesno', bad: 'No' },
              { id: 'clean', label: 'Bus cleanliness', level: 'WARN', active: true, scope: 'ALL', type: 'yesno', bad: 'No' },
            ],
            end: [
              { id: 'fuel', label: 'Fuel level', level: 'WARN', active: true, scope: 'ALL', type: 'choice', opts: ['Full','Low'], bad: 'Low' },
            ],
          }),
        }),
      }),
    };
    // Small in-memory tripChecks collection so history and "already saved" are really exercised
    storedChecks = [];
    const matches = (doc: any, filter: any) =>
      Object.entries(filter).every(([k, v]: [string, any]) =>
        v instanceof Types.ObjectId || v instanceof Date ? String(doc[k]) === String(v) : doc[k] === v,
      );
    const wrap = (value: any) => ({ exec: async () => value, lean: () => ({ exec: async () => value }) });
    mockTripChecksModel = {
      // Emulates the service's single atomic update with an aggregation pipeline (stage 1: push the current
      // record into history if there is one; stage 2: set the new fields from $literal values)
      findOneAndUpdate: jest.fn().mockImplementation((filter: any, update: any, opts: any) => {
        let doc = storedChecks.find((d) => matches(d, filter));
        if (!doc) {
          if (!opts?.upsert) return wrap(null);
          doc = { _id: new Types.ObjectId(), ...filter, toObject() { return this; } };
          storedChecks.push(doc);
        }
        const fields = pipelineFields(update);
        if (doc.result !== undefined) {
          const { at, driverId: d, driver, odometer, result, items, warnings, override } = doc;
          doc.history = [...(doc.history ?? []), { at, driverId: d, driver, odometer, result, items: items ?? [], warnings: warnings ?? [], override: override ?? null }];
        } else {
          doc.history = doc.history ?? [];
        }
        Object.assign(doc, fields);
        return wrap(doc);
      }),
      findOne: jest.fn().mockImplementation((filter: any) => wrap(storedChecks.find((d) => matches(d, filter)) ?? null)),
      exists: jest.fn().mockImplementation((filter: any) => wrap(storedChecks.some((d) => matches(d, filter)) ? { _id: 1 } : null)),
      create: jest.fn().mockImplementation(async (docs: any[]) =>
        docs.map((d) => {
          const doc = { _id: new Types.ObjectId(), history: [], ...d, toObject() { return this; } };
          storedChecks.push(doc);
          return doc;
        }),
      ),
    };
    mockBookingsModel = {};
    const emptyCollection = () => ({
      findOne: jest.fn().mockResolvedValue(null),
      find: jest.fn().mockReturnValue({ toArray: jest.fn().mockResolvedValue([]) }),
    });
    mockConnection = { collection: jest.fn().mockImplementation(() => emptyCollection()) };
    mockOutbox = {
      record: jest.fn().mockResolvedValue(undefined),
    };
    mockAudit = {
      record: jest.fn().mockResolvedValue(undefined),
    };
    mockPermissions = {
      forActor: jest.fn().mockResolvedValue({ roleKeys: ['DRIVER'] }),
    };
    mockTripOperations = {
      startTrip: jest.fn().mockResolvedValue({ status: 'IN_TRANSIT' }),
      endTrip: jest.fn().mockResolvedValue({ status: 'COMPLETED' }),
    };
    mockTransactions = {
      run: jest.fn().mockImplementation(async (fn: any) => fn({})),
    };

    service = new DriverRulesDriverService(
      mockTripsModel,
      mockDriverRulesModel,
      mockRuleDefaultsModel,
      mockTripChecksModel,
      mockBookingsModel,
      mockConnection,
      mockOutbox,
      mockAudit,
      mockPermissions,
      mockTripOperations,
      mockTransactions,
    );
  });

  describe('submitPreTripChecklist', () => {
    it('throws VALIDATION_FAILED when blocking item failed without override', async () => {
      await expect(
        service.submitPreTripChecklist(
          tripId.toHexString(),
          driverId.toHexString(),
          actor,
          {
            odometer: 12000,
            items: [
              { id: 'tyres', label: 'Tyres condition', value: 'No' },
              { id: 'clean', label: 'Bus cleanliness', value: 'Yes' },
            ],
          },
        ),
      ).rejects.toThrow(ApiException);
    });

    it('allows start with override when blocking check failed but reason provided', async () => {
      const res = await service.submitPreTripChecklist(
        tripId.toHexString(),
        driverId.toHexString(),
        actor,
        {
          odometer: 12000,
          items: [
            { id: 'tyres', label: 'Tyres condition', value: 'No' },
            { id: 'clean', label: 'Bus cleanliness', value: 'Yes' },
          ],
          override: { reason: 'Tyre pressure topped up at garage before starting.' },
        },
      );

      expect(res.result).toBe('OVERRIDDEN');
      expect(mockOutbox.record).toHaveBeenCalled();
      expect(mockAudit.record).toHaveBeenCalled();
    });

    it('succeeds and records warning event when only warning check failed', async () => {
      const res = await service.submitPreTripChecklist(
        tripId.toHexString(),
        driverId.toHexString(),
        actor,
        {
          odometer: 12000,
          items: [
            { id: 'tyres', label: 'Tyres condition', value: 'Yes' },
            { id: 'clean', label: 'Bus cleanliness', value: 'No' },
          ],
        },
      );

      expect(res.result).toBe('WARNINGS');
      expect(mockOutbox.record).toHaveBeenCalled();
      expect(mockAudit.record).toHaveBeenCalled();
    });

    it('counts an unanswered blocking item as failed', async () => {
      await expect(
        service.submitPreTripChecklist(tripId.toHexString(), driverId.toHexString(), actor, {
          items: [{ id: 'clean', label: 'Bus cleanliness', value: 'Yes' }],
        }),
      ).rejects.toThrow(/Tyres condition/);
      // the failed check is saved so the start hook can refuse the start
      expect(mockTripChecksModel.findOneAndUpdate).toHaveBeenCalled();
      const saved = pipelineFields(mockTripChecksModel.findOneAndUpdate.mock.calls[0][1]);
      expect(saved.items.find((i: any) => i.id === 'tyres')).toMatchObject({ state: 'FAIL', level: 'BLOCK' });
    });

    it('ignores item ids the operator does not have, so a driver cannot invent items', async () => {
      const res = await service.submitPreTripChecklist(tripId.toHexString(), driverId.toHexString(), actor, {
        items: [
          { id: 'tyres', label: 'x', value: 'Yes' },
          { id: 'clean', label: 'x', value: 'Yes' },
          { id: 'made-up', label: 'Made up', value: 'No' },
        ],
      });
      expect(res.result).toBe('PASSED');
      expect(res.items.map((i: any) => i.id)).toEqual(['tyres', 'clean']);
    });

    it('refuses a driver who is not assigned to the trip', async () => {
      await expect(
        service.submitPreTripChecklist(tripId.toHexString(), new Types.ObjectId().toHexString(), actor, { items: [] }),
      ).rejects.toThrow('You are not assigned to this trip.');
    });

    it('does not accept an override for an item of the locked Abra minimum', async () => {
      mockRuleDefaultsModel.findOne().lean().exec.mockResolvedValue({
        pre: [{ id: 'fit', label: 'Fit to drive', level: 'BLOCK', locked: true, active: true, scope: 'ALL', type: 'yesno', bad: 'No' }],
        end: [],
      });
      await expect(
        service.submitPreTripChecklist(tripId.toHexString(), driverId.toHexString(), actor, {
          items: [{ id: 'fit', label: 'Fit', value: 'No' }],
          override: { reason: 'I feel fine' },
        }),
      ).rejects.toThrow(/cannot be overridden/);
    });

    it('succeeds with PASSED when all checks pass', async () => {
      const res = await service.submitPreTripChecklist(
        tripId.toHexString(),
        driverId.toHexString(),
        actor,
        {
          odometer: 12000,
          items: [
            { id: 'tyres', label: 'Tyres condition', value: 'Yes' },
            { id: 'clean', label: 'Bus cleanliness', value: 'Yes' },
          ],
        },
      );

      expect(res.result).toBe('PASSED');
      expect(mockAudit.record).toHaveBeenCalled();
    });
  });

  describe('submitEndTripChecklist', () => {
    it('submits end-of-trip check and ends trip', async () => {
      tripDoc.status = 'IN_TRANSIT'; // End of trip is only accepted after the bus has left
      const res = await service.submitEndTripChecklist(
        tripId.toHexString(),
        driverId.toHexString(),
        actor,
        {
          odometer: 12500,
          items: [
            { id: 'fuel', label: 'Fuel level', value: 'Full' },
          ],
        },
      );

      expect(res.check.result).toBe('PASSED');
      expect(mockTripOperations.endTrip).toHaveBeenCalledWith(tripId.toHexString(), driverId.toHexString());
      expect(mockAudit.record).toHaveBeenCalled();
    });
  });

  describe('trip states and earlier evidence (round 2, item 3)', () => {
    const ids = () => [tripId.toHexString(), driverId.toHexString(), actor] as const;
    const goodPre = { odometer: 1, items: [{ id: 'tyres', label: 'Tyres condition', value: 'Yes' }, { id: 'clean', label: 'Bus cleanliness', value: 'Yes' }] };
    const overridePre = {
      odometer: 2,
      items: [{ id: 'tyres', label: 'Tyres condition', value: 'No' }, { id: 'clean', label: 'Bus cleanliness', value: 'Yes' }],
      override: { reason: 'Spare fitted, going anyway' },
    };

    it.each(['SCHEDULED', 'BOARDING'])('accepts Before you start while the trip is %s', async (status) => {
      tripDoc.status = status;
      const res = await service.submitPreTripChecklist(...ids(), goodPre);
      expect(res.result).toBe('PASSED');
    });

    it.each(['DEPARTED', 'IN_TRANSIT', 'ARRIVED', 'DELAYED', 'CANCELLED', 'DRAFT'])('refuses Before you start when the trip is %s', async (status) => {
      tripDoc.status = status;
      await expect(service.submitPreTripChecklist(...ids(), goodPre)).rejects.toThrow(/can no longer be sent/);
      expect(storedChecks).toHaveLength(0);
    });

    it('a re-send before departure keeps the earlier submission, override reason and failed items', async () => {
      tripDoc.status = 'BOARDING';
      const first = await service.submitPreTripChecklist(...ids(), overridePre);
      expect(first.result).toBe('OVERRIDDEN');
      const second = await service.submitPreTripChecklist(...ids(), goodPre);
      expect(second.result).toBe('PASSED');
      expect(storedChecks).toHaveLength(1);
      const kept = storedChecks[0].history;
      expect(kept).toHaveLength(1);
      expect(kept[0].result).toBe('OVERRIDDEN');
      expect(kept[0].override.reason).toBe('Spare fitted, going anyway');
      expect(kept[0].items.find((i: any) => i.id === 'tyres').state).toBe('FAIL');
      expect(kept[0].warnings.join(' ')).toContain('Tyres condition');
    });

    it('a refused (failed) re-send does not wipe an earlier saved check either', async () => {
      tripDoc.status = 'SCHEDULED';
      await service.submitPreTripChecklist(...ids(), overridePre);
      await expect(
        service.submitPreTripChecklist(...ids(), { odometer: 3, items: [{ id: 'tyres', label: 'Tyres condition', value: 'No' }] }),
      ).rejects.toThrow(ApiException);
      expect(storedChecks[0].history[0].override.reason).toBe('Spare fitted, going anyway');
    });

    it('a re-send after the bus left is refused and the saved record is untouched', async () => {
      tripDoc.status = 'SCHEDULED';
      await service.submitPreTripChecklist(...ids(), overridePre);
      tripDoc.status = 'IN_TRANSIT';
      await expect(service.submitPreTripChecklist(...ids(), goodPre)).rejects.toThrow(/can no longer be sent/);
      expect(storedChecks[0].result).toBe('OVERRIDDEN');
      expect(storedChecks[0].override.reason).toBe('Spare fitted, going anyway');
      expect(storedChecks[0].history).toHaveLength(0);
    });

    const endBody = { odometer: 9, items: [{ id: 'fuel', label: 'Fuel level', value: 'Full' }] };

    it.each(['DEPARTED', 'IN_TRANSIT', 'DELAYED', 'ARRIVED'])('accepts End of trip when the trip is %s', async (status) => {
      tripDoc.status = status;
      const res = await service.submitEndTripChecklist(...ids(), endBody);
      expect(res.check.kind).toBe('END');
    });

    it.each(['SCHEDULED', 'BOARDING', 'CANCELLED', 'DRAFT'])('refuses End of trip when the trip is %s and saves nothing', async (status) => {
      tripDoc.status = status;
      await expect(service.submitEndTripChecklist(...ids(), endBody)).rejects.toThrow(/has not left yet/);
      expect(mockTripOperations.endTrip).not.toHaveBeenCalled();
      expect(storedChecks).toHaveLength(0);
    });

    it('a refused end (endTrip throws) leaves no END record and no audit row', async () => {
      tripDoc.status = 'IN_TRANSIT';
      mockTripOperations.endTrip.mockRejectedValueOnce(new ApiException('VALIDATION_FAILED', 'Trip is not in progress'));
      await expect(service.submitEndTripChecklist(...ids(), endBody)).rejects.toThrow('Trip is not in progress');
      expect(storedChecks).toHaveLength(0);
      expect(mockAudit.record).not.toHaveBeenCalled();
    });

    it('End of trip cannot be sent twice; the first record stays', async () => {
      tripDoc.status = 'IN_TRANSIT';
      await service.submitEndTripChecklist(...ids(), endBody);
      tripDoc.status = 'ARRIVED';
      await expect(
        service.submitEndTripChecklist(...ids(), { odometer: 10, items: [{ id: 'fuel', label: 'Fuel level', value: 'Low' }] }),
      ).rejects.toThrow(/already sent/);
      expect(storedChecks).toHaveLength(1);
      expect(storedChecks[0].odometer).toBe(9);
    });
  });

  describe('round 3: automatic checks when data is missing', () => {
    const base = { scope: 'ALL', active: true, level: 'BLOCK', locked: true, type: 'auto' };
    const autoRules = [
      { ...base, id: 'licence_valid', label: 'Your driving licence is valid', auto: 'licence' },
      { ...base, id: 'bus_docs_valid', label: 'Bus papers are valid', auto: 'busdocs' },
      { ...base, id: 'location_on', label: 'Location sharing is on', auto: 'location' },
    ];
    const rows: Record<string, any[]> = {};
    const getIds = () => [tripId.toHexString(), driverId.toHexString()] as const;
    const submitIds = () => [tripId.toHexString(), driverId.toHexString(), actor] as const;

    beforeEach(() => {
      for (const k of Object.keys(rows)) delete rows[k];
      tripDoc.busId = new Types.ObjectId();
      mockRuleDefaultsModel.findOne.mockReturnValue({
        lean: () => ({ exec: async () => ({ pre: autoRules, end: [] }) }),
      });
      mockConnection.collection.mockImplementation((name: string) => ({
        findOne: jest.fn().mockResolvedValue(name === 'operator_crew' ? { _id: new Types.ObjectId() } : null),
        find: jest.fn().mockReturnValue({ toArray: async () => rows[name] ?? [] }),
      }));
    });

    const autoOf = async (id: string) => {
      const res = await service.getPreTripChecklist(...getIds());
      return res.items.find((i) => i.id === id)!;
    };

    it('no licence expiry date on file fails with the plain message', async () => {
      rows['crew_documents'] = [{ docType: 'DRIVING_LICENCE' }];
      expect((await autoOf('licence_valid')).autoResult).toEqual({ ok: false, msg: 'No licence expiry date on file. Ask your operator to add it.' });
      rows['crew_documents'] = [];
      expect((await autoOf('licence_valid')).autoResult?.ok).toBe(false);
    });

    it('a valid licence passes and an expired one fails with the old message', async () => {
      rows['crew_documents'] = [{ validTill: new Date(Date.now() + 86_400_000 * 30) }];
      expect((await autoOf('licence_valid')).autoResult?.ok).toBe(true);
      rows['crew_documents'] = [{ validTill: new Date('2020-01-01') }];
      const res = (await autoOf('licence_valid')).autoResult!;
      expect(res.ok).toBe(false);
      expect(res.msg).toMatch(/^Licence expired on .*Give the new copy to your company\.$/);
    });

    it('no bus papers with a date on file fails with the plain message', async () => {
      rows['bus_documents'] = [];
      expect((await autoOf('bus_docs_valid')).autoResult).toEqual({ ok: false, msg: 'No bus papers on file for this bus. Ask your operator to add them.' });
      rows['bus_documents'] = [{ docType: 'RC' }];
      expect((await autoOf('bus_docs_valid')).autoResult?.ok).toBe(false);
    });

    it('valid bus papers pass and an expired one fails with the old message', async () => {
      rows['bus_documents'] = [{ docType: 'RC', validTill: new Date(Date.now() + 86_400_000) }];
      expect((await autoOf('bus_docs_valid')).autoResult).toEqual({ ok: true, msg: 'Papers on file and valid' });
      rows['bus_documents'] = [{ docType: 'PERMIT', docName: 'Permit', validTill: new Date('2020-01-01') }];
      expect((await autoOf('bus_docs_valid')).autoResult).toEqual({ ok: false, msg: 'Expired: Permit. Upload the new copy.' });
    });

    it('location sharing is shown as a yes/no question, not an automatic pass', async () => {
      const item = await autoOf('location_on');
      expect(item).toMatchObject({ type: 'yesno', bad: 'No', hint: 'Is location sharing on? Switch it on in your phone settings, then answer Yes.' });
      expect(item.autoResult).toBeUndefined();
    });

    it('location: no answer or No fails; Yes passes (valid licence and papers present)', async () => {
      rows['crew_documents'] = [{ validTill: new Date(Date.now() + 86_400_000 * 30) }];
      rows['bus_documents'] = [{ docType: 'RC', validTill: new Date(Date.now() + 86_400_000 * 30) }];
      await expect(service.submitPreTripChecklist(...submitIds(), { items: [] } as any)).rejects.toThrow(/Location sharing is on/);
      await expect(
        service.submitPreTripChecklist(...submitIds(), { items: [{ id: 'location_on', label: 'x', value: 'No' }] } as any),
      ).rejects.toThrow(/cannot be overridden/);
      const ok = await service.submitPreTripChecklist(...submitIds(), { items: [{ id: 'location_on', label: 'x', value: 'Yes' }] } as any);
      expect(ok.result).toBe('PASSED');
      expect(ok.items.find((i: any) => i.id === 'location_on')).toMatchObject({ state: 'PASS', value: 'Yes' });
    });

    it('missing licence or papers cannot be overridden and nothing is started', async () => {
      await expect(
        service.submitPreTripChecklist(...submitIds(), { items: [{ id: 'location_on', label: 'x', value: 'Yes' }], override: { reason: 'please' } } as any),
      ).rejects.toThrow(/cannot be overridden/);
    });
  });

  describe('round 3: a duplicate END record is turned into the plain sentence', () => {
    it('a duplicate-key error from the unique index answers "already sent"', async () => {
      tripDoc.status = 'IN_TRANSIT';
      mockTripChecksModel.create.mockRejectedValueOnce(Object.assign(new Error('E11000 duplicate key'), { code: 11000 }));
      await expect(
        service.submitEndTripChecklist(tripId.toHexString(), driverId.toHexString(), actor, { odometer: 1, items: [] } as any),
      ).rejects.toThrow('End of trip was already sent for this trip and cannot be changed.');
    });
  });

  describe('round 4: automatic check of an unknown kind, and the atomic save', () => {
    it('an automatic item of a kind that is not set up FAILS with the plain message (never "Check completed")', async () => {
      mockRuleDefaultsModel.findOne.mockReturnValue({
        lean: () => ({ exec: async () => ({ pre: [{ id: 'odd', label: 'Odd check', scope: 'ALL', active: true, level: 'BLOCK', locked: false, type: 'auto', auto: 'not-a-real-kind' }], end: [] }) }),
      });
      const res = await service.getPreTripChecklist(tripId.toHexString(), driverId.toHexString());
      expect(res.items.find((i) => i.id === 'odd')!.autoResult).toEqual({
        ok: false,
        msg: 'This automatic check is not set up. Ask your operator or Abra support.',
      });
    });

    it('the save is one atomic pipeline update with upsert and no earlier read', async () => {
      await service.submitPreTripChecklist(tripId.toHexString(), driverId.toHexString(), actor, {
        odometer: 1,
        items: [{ id: 'tyres', label: 'x', value: 'Yes' }],
      } as any);
      expect(mockTripChecksModel.findOne).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'PRE' }));
      const [filter, update, opts] = mockTripChecksModel.findOneAndUpdate.mock.calls[0];
      expect(Array.isArray(update)).toBe(true);
      expect(opts).toMatchObject({ upsert: true, returnDocument: 'after' });
      expect(String(filter.tripId)).toBe(String(tripId));
    });

    it('sends one after another keep every earlier one in history, in order; a lost create race is retried', async () => {
      const send = (odometer: number) =>
        service.submitPreTripChecklist(tripId.toHexString(), driverId.toHexString(), actor, { odometer, items: [{ id: 'tyres', label: 'x', value: 'Yes' }] } as any);
      mockTripChecksModel.findOneAndUpdate.mockImplementationOnce(() => ({
        exec: async () => {
          throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
        },
      }));
      await send(1);
      await send(2);
      await send(3);
      expect(storedChecks).toHaveLength(1);
      expect(storedChecks[0].odometer).toBe(3);
      expect(storedChecks[0].history.map((h: any) => h.odometer)).toEqual([1, 2]);
    });
  });
});
