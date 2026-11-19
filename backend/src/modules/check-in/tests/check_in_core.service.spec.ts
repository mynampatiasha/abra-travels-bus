import { Types } from 'mongoose';
import { AppConfigService } from '../../../config/app-config.service';
import { buildQr } from '../../tickets/tickets_customer.service';
import { CheckInCoreService } from '../check_in_core.service';

describe('CheckInCoreService', () => {
  const secret = 'test-otp-secret-key-1234567890123456';
  const config = {
    get: (key: string) => (key === 'OTP_HASH_SECRET' ? secret : ''),
  } as unknown as AppConfigService;

  const tripId = new Types.ObjectId();
  const bookingId = new Types.ObjectId();
  const pnr = 'ABRA123';

  let checkInsModel: any;
  let bookingsModel: any;
  let tripsModel: any;
  let service: CheckInCoreService;

  beforeEach(() => {
    checkInsModel = {
      find: jest.fn().mockReturnValue({ lean: () => ({ exec: async () => [] }) }),
      findOne: jest.fn(),
      findOneAndUpdate: jest.fn().mockResolvedValue({}),
      countDocuments: jest.fn().mockResolvedValue(1),
      bulkWrite: jest.fn().mockResolvedValue({}),
    };
    bookingsModel = {
      find: jest.fn(),
      findOne: jest.fn(),
    };
    tripsModel = {
      findById: jest.fn().mockReturnValue({
        lean: () => ({
          exec: async () => ({
            _id: tripId,
            status: 'BOARDING',
            operatorId: new Types.ObjectId(),
            boardingPoints: [{ pointId: new Types.ObjectId('64f000000000000000000001'), name: 'Point A' }],
          }),
        }),
      }),
      updateOne: jest.fn().mockResolvedValue({}),
    };
    service = new CheckInCoreService(checkInsModel, bookingsModel, tripsModel, config);
  });

  describe('getManifest', () => {
    it('returns active passengers and omits cancelled ones', async () => {
      tripsModel.findById.mockReturnValue({
        lean: () => ({
          exec: async () => ({
            _id: tripId,
            boardingPoints: [{ pointId: new Types.ObjectId('64f000000000000000000001'), name: 'Point A' }],
          }),
        }),
      });

      bookingsModel.find.mockReturnValue({
        lean: () => ({
          exec: async () => [
            {
              _id: bookingId,
              pnr,
              status: 'CONFIRMED',
              boardingPointId: '64f000000000000000000001',
              contact: { mobile: '9876543210' },
              passengers: [
                { seatId: '1A', name: 'Alice', age: 25, gender: 'F', status: 'ACTIVE' },
                { seatId: '1B', name: 'Bob', age: 30, gender: 'M', status: 'CANCELLED' },
              ],
            },
          ],
        }),
      });

      const manifest = await service.getManifest(tripId.toHexString());
      expect(manifest).toHaveLength(1);
      expect(manifest[0]!.name).toBe('Alice');
      expect(manifest[0]!.seatId).toBe('1A');
      expect(manifest[0]!.status).toBe('BOOKED');
      expect(manifest[0]!.contactMobile).toBe('******3210');
    });
  });

  describe('checkInPassenger', () => {
    it('successfully checks in passenger with valid QR code signature', async () => {
      const validQr = buildQr(secret, bookingId.toHexString(), pnr);

      bookingsModel.findOne.mockReturnValue({
        lean: () => ({
          exec: async () => ({
            _id: bookingId,
            tripId,
            pnr,
            status: 'CONFIRMED',
            passengers: [{ seatId: '1A', name: 'Alice', status: 'ACTIVE' }],
          }),
        }),
      });

      const result = await service.checkInPassenger(tripId.toHexString(), new Types.ObjectId().toHexString(), {
        qrCode: validQr,
      });

      expect(result.success).toBe(true);
      expect(result.pnr).toBe(pnr);
      expect(result.passengerName).toBe('Alice');
      expect(checkInsModel.findOneAndUpdate).toHaveBeenCalled();
    });

    it('rejects tampered or forged QR code signature', async () => {
      const tamperedQr = `ABR1.${bookingId.toHexString()}.${pnr}.fake_signature_hex`;

      await expect(
        service.checkInPassenger(tripId.toHexString(), new Types.ObjectId().toHexString(), {
          qrCode: tamperedQr,
        }),
      ).rejects.toThrow('Invalid or tampered ticket QR code.');
    });

    it('rejects check-in for a cancelled booking', async () => {
      const validQr = buildQr(secret, bookingId.toHexString(), pnr);

      bookingsModel.findOne.mockReturnValue({
        lean: () => ({
          exec: async () => ({
            _id: bookingId,
            tripId,
            pnr,
            status: 'CANCELLED',
            passengers: [{ seatId: '1A', name: 'Alice', status: 'ACTIVE' }],
          }),
        }),
      });

      await expect(
        service.checkInPassenger(tripId.toHexString(), new Types.ObjectId().toHexString(), {
          qrCode: validQr,
        }),
      ).rejects.toThrow('This booking was cancelled.');
    });

    it('rejects check-in for a cancelled passenger (C18)', async () => {
      const validQr = buildQr(secret, bookingId.toHexString(), pnr);

      bookingsModel.findOne.mockReturnValue({
        lean: () => ({
          exec: async () => ({
            _id: bookingId,
            tripId,
            pnr,
            status: 'PARTIALLY_CANCELLED',
            passengers: [
              { seatId: '1A', name: 'Alice', status: 'CANCELLED' },
              { seatId: '1B', name: 'Bob', status: 'ACTIVE' },
            ],
          }),
        }),
      });

      await expect(
        service.checkInPassenger(tripId.toHexString(), new Types.ObjectId().toHexString(), {
          qrCode: validQr,
          seatId: '1A',
        }),
      ).rejects.toThrow('This passenger ticket was cancelled and cannot be checked in.');
    });

    it('rejects manual check-in without seatId', async () => {
      await expect(
        service.checkInPassenger(tripId.toHexString(), new Types.ObjectId().toHexString(), {
          bookingId: bookingId.toHexString(),
        }),
      ).rejects.toThrow('Manual check-in requires selecting a passenger row with both bookingId and seatId');
    });

    it('rejects check-in if trip has already arrived', async () => {
      tripsModel.findById.mockReturnValue({
        lean: () => ({
          exec: async () => ({
            _id: tripId,
            status: 'ARRIVED',
          }),
        }),
      });

      await expect(
        service.checkInPassenger(tripId.toHexString(), new Types.ObjectId().toHexString(), {
          bookingId: bookingId.toHexString(),
          seatId: '1A',
        }),
      ).rejects.toThrow('Check-in is only allowed while the trip is active');
    });
  });

  describe('finalizeManifestResults (C13)', () => {
    it('marks passengers who did not check in as NO_SHOW', async () => {
      bookingsModel.find.mockReturnValue({
        lean: () => ({
          exec: async () => [
            {
              _id: bookingId,
              pnr,
              status: 'CONFIRMED',
              passengers: [
                { seatId: '1A', name: 'Alice', status: 'ACTIVE' },
                { seatId: '1B', name: 'Charlie', status: 'ACTIVE' },
              ],
            },
          ],
        }),
      });

      // 1A was checked in, 1B was not
      checkInsModel.find.mockReturnValue({
        lean: () => ({
          exec: async () => [
            {
              tripId,
              bookingId,
              seatId: '1A',
              status: 'CHECKED_IN',
            },
          ],
        }),
      });

      const res = await service.finalizeManifestResults(tripId.toHexString());
      expect(res.checkedIn).toBe(1);
      expect(res.noShows).toBe(1);
      expect(checkInsModel.bulkWrite).toHaveBeenCalledTimes(1);
    });
  });
});
