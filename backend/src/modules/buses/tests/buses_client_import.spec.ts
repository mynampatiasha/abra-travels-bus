import { Types } from 'mongoose';
import { type ImportContext } from '../../catalogue-shared/catalogue_import_manage.service';
import { type BusesClientManageService } from '../buses_client_manage.service';
import { clientBusImportSpec } from '../buses_client_import';

describe('client bus import rows', () => {
  const operatorId = new Types.ObjectId();
  const otherOperator = new Types.ObjectId();
  const busTypeId = new Types.ObjectId();
  const driverId = new Types.ObjectId();
  const conductorId = new Types.ObjectId();
  let taken: string[] = [];

  function contextFor(): ImportContext<BusesClientManageService> {
    const lean = (rows: unknown[]) => ({ find: () => ({ lean: () => ({ exec: () => Promise.resolve(rows) }) }) });
    const models: Record<string, unknown> = {
      BusType: lean([{ _id: busTypeId, name: 'AC Sleeper' }]),
      Amenity: lean([{ _id: new Types.ObjectId(), key: 'WIFI', name: 'Wi-Fi' }, { _id: new Types.ObjectId(), key: 'CHARGING_POINT', name: 'Charging point' }]),
    };
    const crewFind = jest.fn().mockReturnValue({
      toArray: () =>
        Promise.resolve([
          { _id: driverId, name: 'Ramesh', phone: '+919876543210', role: 'DRIVER', status: 'ACTIVE' },
          { _id: conductorId, name: 'Suresh', phone: '+919876543211', role: 'CONDUCTOR', status: 'ACTIVE' },
        ]),
    });
    const connection = {
      model: (name: string) => models[name],
      collection: (name: string) =>
        name === 'operator_crew'
          ? { find: crewFind }
          : { countDocuments: (filter: { registrationNumber: string }) => Promise.resolve(taken.includes(filter.registrationNumber) ? 1 : 0) },
    };
    return { connection: connection as never, service: {} as never, state: {} };
  }

  const row = (values: Record<string, string>) => ({
    registration: 'TS09 UB 1234',
    bus_name: 'Kaveri Gold',
    bus_type: 'AC Sleeper',
    seats: '36',
    ...values,
  });

  async function prepare(values: Record<string, string>, context = contextFor(), rowNumber = 2) {
    const spec = clientBusImportSpec(operatorId);
    if (!context.state.busTypes) await spec.begin!(context);
    return spec.prepare(row(values), context, rowNumber);
  }

  beforeEach(() => {
    taken = [];
  });

  it('a right row becomes the same body as Add bus', async () => {
    const prepared = await prepare({
      layout: '2+1 sleeper',
      amenities: 'WIFI; Charging point',
      make: 'Volvo',
      insurance_expiry: '2027-03-31',
      default_driver: '9876543210',
      default_conductor: conductorId.toHexString(),
      operator_id: operatorId.toHexString(),
    });
    expect(prepared).toEqual({
      label: 'TS09 UB 1234',
      dto: {
        registrationNumber: 'TS09UB1234',
        name: 'Kaveri Gold',
        busTypeId: busTypeId.toHexString(),
        seatCapacity: 36,
        amenities: ['WIFI', 'CHARGING_POINT'],
        seatLayoutType: '2+1 Sleeper',
        make: 'Volvo',
        insuranceExpiryDate: '2027-03-31',
        defaultDriverId: driverId.toHexString(),
        defaultConductorId: conductorId.toHexString(),
      },
    });
  });

  it('every wrong value is named', async () => {
    const prepared = await prepare({
      registration: '',
      bus_type: 'Flying Carpet',
      seats: '250',
      layout: '3+3',
      amenities: 'Jacuzzi',
      insurance_expiry: '31/03/2027',
      default_driver: '9876543211',
    });
    expect('errors' in prepared).toBe(true);
    const text = 'errors' in prepared ? prepared.errors.join('\n') : '';
    expect(text).toMatch(/Bus Type: "Flying Carpet" is not an active bus type/);
    expect(text).toMatch(/Layout: "3\+3" is not a seat arrangement/);
    expect(text).toMatch(/Amenities: "Jacuzzi" is not an amenity/);
    expect(text).toMatch(/Default Driver: Suresh is not a driver/);
    expect(text).toMatch(/^Registration:/m);
    expect(text).toMatch(/^Seats:/m);
    expect(text).toMatch(/^Insurance Expiry:/m);
    expect(text).not.toMatch(/busTypeId/);
  });

  it("another operator's id and a stranger's phone are refused", async () => {
    const mine = await prepare({ operator_id: otherOperator.toHexString() });
    expect('errors' in mine && mine.errors).toEqual(['Operator ID: you can only add buses to your own company.']);
    const stranger = await prepare({ default_driver: new Types.ObjectId().toHexString() });
    expect('errors' in stranger && stranger.errors[0]).toMatch(/choose a driver from your crew list/);
    const strangerPhone = await prepare({ default_driver: '9000000001' });
    expect('errors' in strangerPhone && strangerPhone.errors[0]).toMatch(/choose a driver from your crew list/);
  });

  it('a registration that exists, or repeats in the file, is refused', async () => {
    taken = ['TS09UB1234'];
    const existing = await prepare({});
    expect('errors' in existing && existing.errors).toEqual(['A bus with registration TS09UB1234 already exists.']);
    taken = [];
    const context = contextFor();
    expect('dto' in (await prepare({}, context, 2))).toBe(true);
    const again = await prepare({ registration: 'ts09-ub-1234' }, context, 3);
    expect('errors' in again && again.errors).toEqual(['Registration TS09UB1234 is already in row 2 of this file.']);
  });

  it('seats that are not a number say so', async () => {
    const prepared = await prepare({ seats: 'forty' });
    expect('errors' in prepared && prepared.errors[0]).toBe('Seats: "forty" is not a number.');
  });
});
