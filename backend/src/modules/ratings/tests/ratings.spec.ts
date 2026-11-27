import { Types } from 'mongoose';
import { RatingsService } from '../ratings.service';

describe('RatingsService', () => {
  const customerId = new Types.ObjectId();
  const operatorId = new Types.ObjectId();
  const tripId = new Types.ObjectId();
  const bookingId = new Types.ObjectId();

  function buildService(options: {
    bookingStatus?: string;
    departureAt?: Date;
    tripStatus?: string;
    existingRatings?: any[];
  } = {}) {
    const storedRatings: any[] = [...(options.existingRatings ?? [])];
    const execOf = (v: unknown) => ({ lean: () => ({ exec: () => Promise.resolve(v) }) });
    const booking = {
      _id: bookingId,
      customerId,
      operatorId,
      tripId,
      pnr: 'ABR123456',
      status: options.bookingStatus ?? 'COMPLETED',
      departureAt: options.departureAt ?? new Date(Date.now() - 86_400_000),
      passengers: [{ name: 'Asha' }],
      contact: { mobile: '9876543210' },
    };
    const trip = {
      _id: tripId,
      operatorId,
      route: 'Bengaluru to Mysuru',
      status: options.tripStatus ?? 'ARRIVED',
      departureAt: options.departureAt ?? new Date(Date.now() - 86_400_000),
      arrivalAt: options.departureAt ?? new Date(Date.now() - 80_000_000),
    };
    const connection = {
      collection: jest.fn(() => ({
        find: () => ({ toArray: () => Promise.resolve([{ _id: operatorId, displayName: 'Abra Travels' }]) }),
        findOne: () => Promise.resolve({ _id: operatorId, displayName: 'Abra Travels' }),
      })),
    };
    const ratingsModel = {
      findOne: jest.fn((q: Record<string, unknown>) =>
        execOf(
          storedRatings.find((r) => {
            if (q.bookingId && !r.bookingId.equals(q.bookingId)) return false;
            if (q._id && !r._id.equals(q._id)) return false;
            const op = q.operatorId as Types.ObjectId | { $in: Types.ObjectId[] } | undefined;
            if (op && '$in' in op && !op.$in.some((id) => r.operatorId.equals(id))) return false;
            if (op && !('$in' in op) && !r.operatorId.equals(op)) return false;
            return true;
          }) ?? null,
        ),
      ),
      create: jest.fn(async (doc: Record<string, unknown>) => {
        const created = { _id: new Types.ObjectId(), createdAt: new Date(), updatedAt: new Date(), ...doc };
        storedRatings.push(created);
        return { toObject: () => created };
      }),
      findByIdAndUpdate: jest.fn((id: Types.ObjectId, update: { $set: Record<string, unknown> }) => {
        const found = storedRatings.find((r) => r._id.equals(id));
        if (found) Object.assign(found, update.$set);
        return execOf(found ?? null);
      }),
      findOneAndUpdate: jest.fn((q: { _id: Types.ObjectId }, update: { $set: Record<string, unknown> }) => {
        const found = storedRatings.find((r) => r._id.equals(q._id));
        if (found) Object.assign(found, update.$set);
        return execOf(found ?? null);
      }),
      find: jest.fn(() => ({
        sort: () => ({
          skip: () => ({
            limit: () => ({
              lean: () => ({ exec: () => Promise.resolve(storedRatings) }),
            }),
          }),
        }),
      })),
      countDocuments: jest.fn(() => Promise.resolve(storedRatings.length)),
      aggregate: jest.fn(() => ({
        exec: () => {
          const counts = new Map<number, number>();
          for (const r of storedRatings) counts.set(r.stars, (counts.get(r.stars) ?? 0) + 1);
          return Promise.resolve([...counts.entries()].map(([_id, count]) => ({ _id, count })));
        },
      })),
    };
    const bookingsModel = {
      findOne: jest.fn((q: { _id: Types.ObjectId; customerId: Types.ObjectId }) =>
        execOf(q._id.equals(bookingId) && q.customerId.equals(customerId) ? booking : null),
      ),
    };
    const tripsModel = { findById: jest.fn(() => execOf(trip)) };
    const changes = {
      run: jest.fn(async (opts: { apply: (s: unknown) => Promise<unknown> }) => opts.apply({})),
    };
    return {
      service: new RatingsService(
        connection as never,
        ratingsModel as never,
        bookingsModel as never,
        tripsModel as never,
        changes as never,
      ),
      storedRatings,
      ratingsModel,
    };
  }

  const customerActor = { userId: customerId.toHexString(), userType: 'CUSTOMER' as const };
  const opActor = {
    userId: new Types.ObjectId().toHexString(),
    userType: 'OPERATOR_STAFF' as const,
    operatorId: operatorId.toHexString(),
  };

  it('rejects rating an uncompleted or cancelled booking', async () => {
    const { service } = buildService({
      bookingStatus: 'CONFIRMED',
      tripStatus: 'SCHEDULED',
      departureAt: new Date(Date.now() + 86_400_000),
    });
    await expect(
      service.submit(customerActor as never, bookingId.toHexString(), {
        stars: 5,
        tags: ['CLEANLINESS'],
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
  });

  it('allows one rating per booking, edits within window, and rejects edit after expiry', async () => {
    const { service } = buildService();
    const t0 = new Date('2026-11-26T10:00:00Z');
    const created = await service.submit(
      customerActor as never,
      bookingId.toHexString(),
      { stars: 4, tags: ['PUNCTUALITY'], comment: 'On time' },
      t0,
    );
    expect(created.stars).toBe(4);
    expect(created.canEdit).toBe(true);

    // Second submit rejected
    await expect(
      service.submit(
        customerActor as never,
        bookingId.toHexString(),
        { stars: 5, tags: [] },
        t0,
      ),
    ).rejects.toMatchObject({ code: 'ALREADY_REGISTERED' });

    // Edit within window succeeds
    const edited = await service.update(
      customerActor as never,
      bookingId.toHexString(),
      { stars: 5, tags: ['CLEANLINESS', 'PUNCTUALITY'], comment: 'Very clean' },
      new Date('2026-11-26T12:00:00Z'),
    );
    expect(edited.stars).toBe(5);

    // Edit after 24h window fails
    await expect(
      service.update(
        customerActor as never,
        bookingId.toHexString(),
        { stars: 3, tags: [] },
        new Date('2026-11-28T00:00:00Z'),
      ),
    ).rejects.toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
  });

  it('computes averages, enforces tenant isolation, and marks follow-up complete', async () => {
    const r1Id = new Types.ObjectId();
    const { service, ratingsModel } = buildService({
      existingRatings: [
        {
          _id: r1Id,
          bookingId: new Types.ObjectId(),
          customerId,
          operatorId,
          tripId,
          pnr: 'ABR1',
          routeName: 'Hyderabad to Bengaluru',
          customerName: 'Asha',
          customerPhone: '9876543210',
          stars: 5,
          tags: ['OVERALL_EXPERIENCE'],
          followUpStatus: 'PENDING',
          editableUntil: new Date(Date.now() + 3600_000),
          createdAt: new Date(),
        },
        {
          _id: new Types.ObjectId(),
          bookingId: new Types.ObjectId(),
          customerId,
          operatorId,
          tripId,
          pnr: 'ABR2',
          routeName: 'Hyderabad to Bengaluru',
          customerName: 'Ravi',
          customerPhone: '9876543211',
          stars: 4,
          tags: ['CLEANLINESS'],
          followUpStatus: 'PENDING',
          editableUntil: new Date(Date.now() + 3600_000),
          createdAt: new Date(),
        },
      ],
    });

    const list = await service.listForOperator(opActor as never, {
      operatorId: new Types.ObjectId().toHexString(), // ignored in favor of actor.operatorId
      page: 1,
      pageSize: 20,
    });
    expect(ratingsModel.find).toHaveBeenCalledWith(expect.objectContaining({ operatorId }));
    expect(list.summary.average).toBe(4.5);
    expect(list.summary.total).toBe(2);
    expect(list.summary.breakdown).toEqual({ '5': 1, '4': 1, '3': 0, '2': 0, '1': 0 });

    const completed = await service.markComplete(
      opActor as never,
      { ip: '127.0.0.1' } as never,
      r1Id.toHexString(),
      'Called passenger',
      'operator',
    );
    expect(completed.followUpStatus).toBe('COMPLETED');
  });

  it('staff limited to selected operators see only those operators\' ratings', async () => {
    const otherOperator = new Types.ObjectId();
    const ratingId = new Types.ObjectId();
    const { service, ratingsModel } = buildService({
      existingRatings: [
        {
          _id: ratingId,
          bookingId: new Types.ObjectId(),
          customerId,
          operatorId,
          tripId,
          pnr: 'ABR1',
          routeName: 'Hyderabad to Bengaluru',
          customerName: 'Asha',
          customerPhone: '9876543210',
          stars: 5,
          tags: [],
          followUpStatus: 'PENDING',
          editableUntil: new Date(Date.now() + 3600_000),
          createdAt: new Date(),
        },
      ],
    });
    const staff = (operatorIds: string[]) => ({
      userId: new Types.ObjectId().toHexString(),
      userType: 'STAFF' as const,
      dataScope: { type: 'SELECTED_OPERATORS' as const, operatorIds },
    });
    const allStaff = {
      userId: new Types.ObjectId().toHexString(),
      userType: 'STAFF' as const,
      dataScope: { type: 'ALL' as const, operatorIds: [] },
    };

    // Full-scope staff: no operator limit
    await service.listForAdmin(allStaff as never, { page: 1, pageSize: 20 });
    expect(ratingsModel.find).toHaveBeenLastCalledWith({});

    // Limited staff: only their operators, also when no operator is asked for
    await service.listForAdmin(staff([otherOperator.toHexString()]) as never, { page: 1, pageSize: 20 });
    expect(ratingsModel.find).toHaveBeenLastCalledWith({ operatorId: { $in: [otherOperator] } });

    // Asking for an operator outside the scope gives nothing
    await service.listForAdmin(staff([otherOperator.toHexString()]) as never, {
      operatorId: operatorId.toHexString(),
      page: 1,
      pageSize: 20,
    });
    expect(ratingsModel.find).toHaveBeenLastCalledWith({ operatorId: { $in: [] } });

    // One record: outside the scope is not found, inside it is shown
    await expect(
      service.getOne(staff([otherOperator.toHexString()]) as never, ratingId.toHexString(), 'admin'),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
    const shown = await service.getOne(staff([operatorId.toHexString()]) as never, ratingId.toHexString(), 'admin');
    expect(shown.id).toBe(ratingId.toHexString());
    await expect(
      service.markComplete(
        staff([otherOperator.toHexString()]) as never,
        { ip: '127.0.0.1' } as never,
        ratingId.toHexString(),
        undefined,
        'admin',
      ),
    ).rejects.toMatchObject({ code: 'RESOURCE_NOT_FOUND' });
  });
});
