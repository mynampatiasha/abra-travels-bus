import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type Model, Schema, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { OutboxService } from '../../events/outbox.service';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { routeEndsOf } from '../trips/route_ends';
import {
  STALE_AFTER_SECONDS,
  isActiveTrip,
  minutesUntil,
  routeProgress,
  type PointLike,
  type StopView,
} from '../live-tracking/route_progress';

/**
 * Public website (Phase 10, master plan Appendix H): enquiries from the Contact and Partner pages,
 * Track my bus (PNR and phone), the operator page and the refund table. Everything shown comes from
 * real records; nothing is invented when a record is missing.
 */

// ===== 1. ENQUIRIES (collection website_enquiries) =====

export const WEBSITE_ENQUIRY_MODEL = 'WebsiteEnquiry';
export const ENQUIRY_TYPES = ['contact', 'partner'] as const;
export type EnquiryType = (typeof ENQUIRY_TYPES)[number];
export const ENQUIRY_STATUSES = ['NEW', 'CONTACTED', 'CLOSED'] as const;
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];

export interface WebsiteEnquiry {
  enquiryNo: string;
  type: EnquiryType;
  name: string;
  mobile: string;
  email: string;
  pnr: string;
  message: string;
  companyName: string;
  city: string;
  fleetSize: number | null;
  status: EnquiryStatus;
  note: string;
  ipHash: string;
  createdAt?: Date;
  updatedAt?: Date;
}
type StoredEnquiry = WebsiteEnquiry & { _id: Types.ObjectId };

export const websiteEnquirySchema = new Schema<WebsiteEnquiry>(
  {
    enquiryNo: { type: String, required: true, unique: true },
    type: { type: String, enum: ENQUIRY_TYPES, required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    mobile: { type: String, required: true },
    email: { type: String, default: '' },
    pnr: { type: String, default: '' },
    message: { type: String, default: '', maxlength: 2000 },
    companyName: { type: String, default: '' },
    city: { type: String, default: '' },
    fleetSize: { type: Number, default: null },
    status: { type: String, enum: ENQUIRY_STATUSES, default: 'NEW' },
    note: { type: String, default: '', maxlength: 1000 },
    ipHash: { type: String, default: '' },
  },
  { collection: 'website_enquiries', timestamps: true, versionKey: false },
);
websiteEnquirySchema.index({ type: 1, status: 1, createdAt: -1 });

export interface EnquiryInput {
  type: EnquiryType;
  name: string;
  mobile: string;
  email?: string | undefined;
  pnr?: string | undefined;
  message?: string | undefined;
  companyName?: string | undefined;
  city?: string | undefined;
  fleetSize?: number | undefined;
  /** Honeypot: people never fill it, bots do. */
  website?: string | undefined;
}

export interface EnquiryView {
  id: string;
  enquiryNo: string;
  type: EnquiryType;
  name: string;
  mobile: string;
  email: string;
  pnr: string;
  message: string;
  companyName: string;
  city: string;
  fleetSize: number | null;
  status: EnquiryStatus;
  note: string;
  createdAt: string;
}

/** The same answer for every accepted enquiry (and for a bot caught by the honeypot). */
export const ENQUIRY_THANKS: Record<EnquiryType, string> = {
  contact: 'Message sent. We usually reply within a few hours.',
  partner: 'Thank you. Our team will contact you within 2 working days.',
};

function tenDigits(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : '';
}

function fieldError(path: string, message: string): ApiException {
  return new ApiException('VALIDATION_FAILED', message, {
    location: 'body',
    issues: [{ path, code: 'custom', message }],
  });
}

function enquiryViewOf(row: StoredEnquiry): EnquiryView {
  return {
    id: row._id.toHexString(),
    enquiryNo: row.enquiryNo,
    type: row.type,
    name: row.name,
    mobile: row.mobile,
    email: row.email,
    pnr: row.pnr,
    message: row.message,
    companyName: row.companyName,
    city: row.city,
    fleetSize: row.fleetSize,
    status: row.status,
    note: row.note,
    createdAt: (row.createdAt ?? new Date()).toISOString(),
  };
}

// ===== 2. TRACK MY BUS, OPERATOR PAGE, REFUND TABLE: view types =====

export interface PublicTrackView {
  found: boolean;
  message?: string;
  pnr?: string;
  route?: { from: string; to: string };
  operator?: string;
  busType?: string;
  departureAt?: string;
  status?: string;
  latitude?: number;
  longitude?: number;
  lastSeenSecondsAgo?: number;
  isLive?: boolean;
  etaMinutes?: number;
  speed?: number;
  delayMinutes?: number;
  nextStopName?: string;
  progressPercent?: number;
  stops?: StopView[];
}

export interface OperatorPageView {
  id: string;
  name: string;
  slug: string;
  fleetSize: number;
  routesServed: number;
  amenities: string[];
}

export interface RefundSlabView {
  hoursBefore: number;
  refundPct: number;
}

const NOT_FOUND_TRACK = 'We could not find a trip for this PNR and phone number.';

export function slugOf(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ===== 3. THE SERVICE =====

@Injectable()
export class WebsitePublicService {
  constructor(
    @InjectModel(WEBSITE_ENQUIRY_MODEL) private readonly enquiries: Model<WebsiteEnquiry>,
    @InjectConnection() private readonly connection: Connection,
    private readonly rateLimiter: RateLimiterService,
    private readonly outbox: OutboxService,
    private readonly changes: AuditedChangeRunner,
  ) {}

  private async limit(scope: string, ipHash: string, max: number, seconds: number): Promise<void> {
    const decision = await this.rateLimiter.hit(
      this.rateLimiter.key('website', scope, ipHash),
      max,
      seconds,
    );
    if (!decision.allowed) {
      throw new ApiException(
        'RATE_LIMITED',
        'Too many tries. Please wait a few minutes and try again.',
      );
    }
  }

  /**
   * Contact and Partner forms. Stored for admin, one event for the admin notice. The reply never
   * says whether an email or phone is already known, so the form cannot be used to find accounts.
   */
  async submitEnquiry(
    input: EnquiryInput,
    ipHash: string,
  ): Promise<{ success: true; message: string }> {
    await this.limit('enquiry', ipHash, 10, 600);
    const thanks = { success: true as const, message: ENQUIRY_THANKS[input.type] };
    if (input.website && input.website.trim().length > 0) return thanks;

    const mobile = tenDigits(input.mobile);
    if (!mobile) throw fieldError('mobile', 'Please enter a valid 10-digit mobile number.');
    const name = input.name.trim();
    if (name.length < 2) throw fieldError('name', 'Please enter your name.');
    const email = (input.email ?? '').trim().toLowerCase();
    const message = (input.message ?? '').trim();

    if (input.type === 'contact' && message.length < 5) {
      throw fieldError('message', 'Please write a message of at least 5 characters.');
    }
    if (input.type === 'partner') {
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw fieldError('email', 'Please enter a valid email.');
      if ((input.companyName ?? '').trim().length < 2)
        throw fieldError('companyName', 'Please enter the company name.');
      if ((input.city ?? '').trim().length < 2) throw fieldError('city', 'Please enter the city.');
    }

    // Repeats of the same open partner enquiry are kept as one record (no new row, same reply)
    if (input.type === 'partner') {
      const open = await this.enquiries
        .exists({ type: 'partner', email, status: { $ne: 'CLOSED' } })
        .exec();
      if (open) return thanks;
    }

    const enquiryNo = `EQ-${new Types.ObjectId().toHexString().slice(-8).toUpperCase()}`;
    const session = await this.connection.startSession();
    try {
      await session.withTransaction(async () => {
        const [doc] = await this.enquiries.create(
          [
            {
              enquiryNo,
              type: input.type,
              name,
              mobile,
              email,
              pnr: (input.pnr ?? '').trim().toUpperCase().slice(0, 30),
              message: message.slice(0, 2000),
              companyName: (input.companyName ?? '').trim().slice(0, 160),
              city: (input.city ?? '').trim().slice(0, 80),
              fleetSize:
                input.type === 'partner' ? Math.max(1, Math.floor(input.fleetSize ?? 1)) : null,
              status: 'NEW',
              note: '',
              ipHash,
            },
          ],
          { session },
        );
        if (!doc) throw new Error('Enquiry was not stored');
        await this.outbox.record(
          {
            type: 'enquiry.received',
            aggregateType: 'website_enquiry',
            aggregateId: doc._id.toHexString(),
            payload: {
              enquiryId: doc._id.toHexString(),
              enquiryNo,
              type: input.type,
              name,
              companyName: doc.companyName,
              city: doc.city,
            },
          },
          session,
        );
      });
    } finally {
      await session.endSession();
    }
    return thanks;
  }

  async listEnquiries(query: {
    type?: EnquiryType | undefined;
    status?: EnquiryStatus | undefined;
    search?: string | undefined;
    page: number;
    pageSize: number;
  }): Promise<PaginatedResult<EnquiryView>> {
    const filter: Record<string, unknown> = {};
    if (query.type) filter.type = query.type;
    if (query.status) filter.status = query.status;
    const q = query.search?.trim();
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { name: rx },
        { companyName: rx },
        { email: rx },
        { mobile: rx },
        { enquiryNo: rx },
        { city: rx },
      ];
    }
    const [rows, total] = await Promise.all([
      this.enquiries
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((query.page - 1) * query.pageSize)
        .limit(query.pageSize)
        .lean<StoredEnquiry[]>()
        .exec(),
      this.enquiries.countDocuments(filter).exec(),
    ]);
    return new PaginatedResult(rows.map(enquiryViewOf), query.page, query.pageSize, total);
  }

  async updateEnquiry(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    id: string,
    input: { status: EnquiryStatus; note?: string | undefined },
  ): Promise<EnquiryView> {
    if (!Types.ObjectId.isValid(id))
      throw new ApiException('RESOURCE_NOT_FOUND', 'Enquiry not found.');
    const existing = await this.enquiries.findById(id).lean<StoredEnquiry>().exec();
    if (!existing) throw new ApiException('RESOURCE_NOT_FOUND', 'Enquiry not found.');
    const saved = await this.changes.run<StoredEnquiry>({
      actor,
      client,
      action: 'website.enquiry.updated',
      entityType: 'website-enquiry',
      before: { status: existing.status, note: existing.note },
      apply: async (session) => {
        const row = await this.enquiries
          .findOneAndUpdate(
            { _id: existing._id },
            {
              $set: {
                status: input.status,
                note: (input.note ?? existing.note).trim().slice(0, 1000),
              },
            },
            { new: true, session },
          )
          .lean<StoredEnquiry>()
          .exec();
        if (!row) throw new ApiException('RESOURCE_NOT_FOUND', 'Enquiry not found.');
        return row;
      },
      describe: (row) => ({ status: row.status, note: row.note }),
    });
    return enquiryViewOf(saved);
  }

  /**
   * Track my bus (plan H.5): PNR and the phone number on the booking. A wrong phone gets the same
   * answer as an unknown PNR. Only trip-level facts are shown (route, operator, bus type, times,
   * position); never names, seats, fares or the phone itself.
   */
  async track(pnrText: string, phoneText: string, ipHash: string): Promise<PublicTrackView> {
    await this.limit('track', ipHash, 20, 60);
    const pnr = pnrText.trim().toUpperCase();
    const phone = tenDigits(phoneText);
    if (pnr.length < 4 || !phone) return { found: false, message: NOT_FOUND_TRACK };

    const booking = await this.connection
      .collection<{
        _id: Types.ObjectId;
        pnr: string;
        tripId: Types.ObjectId;
        contact?: { mobile?: string };
        status?: string;
      }>('bookings')
      .findOne({ pnr }, { projection: { tripId: 1, contact: 1, pnr: 1, status: 1 } });
    if (!booking || tenDigits(booking.contact?.mobile ?? '') !== phone) {
      return { found: false, message: NOT_FOUND_TRACK };
    }
    const trip = await this.connection
      .collection<{
        _id: Types.ObjectId;
        operatorId: Types.ObjectId;
        route?: string;
        departureAt?: Date;
        status: string;
        bus?: { busTypeName?: string };
        arrivalAt?: Date;
        delayMinutes?: number;
        boardingPoints?: PointLike[];
        droppingPoints?: PointLike[];
      }>('trips')
      .findOne({ _id: booking.tripId });
    if (!trip) return { found: false, message: NOT_FOUND_TRACK };
    const operator = await this.connection
      .collection<{ displayName?: string; companyName?: string }>('operators')
      .findOne({ _id: trip.operatorId }, { projection: { displayName: 1, companyName: 1 } });

    // The last GPS point the driver app sent (Phase 5); none yet means no position is shown.
    // A finished trip or a cancelled ticket shows no position at all.
    const over =
      ['ARRIVED', 'CANCELLED'].includes(trip.status) ||
      ['CANCELLED', 'REFUNDED'].includes(booking.status ?? '');
    const live = over
      ? null
      : await this.connection
          .collection<{
            latitude: number;
            longitude: number;
            recordedAt: Date;
            speed?: number;
            etaMinutes?: number;
          }>('live_tracking')
          .findOne({ tripId: trip._id });
    const { from, to } = await routeEndsOf(this.connection, trip);
    const view: PublicTrackView = {
      found: true,
      pnr,
      route: { from, to },
      operator: operator?.displayName || operator?.companyName || '',
      busType: trip.bus?.busTypeName ?? '',
      status: trip.status,
      ...(trip.departureAt ? { departureAt: new Date(trip.departureAt).toISOString() } : {}),
    };
    if (live && typeof live.latitude === 'number') {
      const secondsAgo = Math.max(
        0,
        Math.round((Date.now() - new Date(live.recordedAt).getTime()) / 1000),
      );
      view.latitude = live.latitude;
      view.longitude = live.longitude;
      view.lastSeenSecondsAgo = secondsAgo;
      view.isLive = secondsAgo < STALE_AFTER_SECONDS;
      view.speed = view.isLive ? (live.speed ?? 0) : 0;
      if (typeof live.etaMinutes === 'number') view.etaMinutes = live.etaMinutes;
    } else {
      view.isLive = false;
    }
    if (!over) {
      const now = new Date();
      view.delayMinutes = trip.status === 'DELAYED' ? (trip.delayMinutes ?? 0) : 0;
      if (isActiveTrip(trip.status) && view.etaMinutes === undefined) {
        view.etaMinutes = minutesUntil(trip.arrivalAt, view.delayMinutes, now);
      }
      const progress = routeProgress(trip, live ?? undefined, now);
      view.nextStopName = progress.nextStopName;
      view.progressPercent = progress.progressPercent;
      view.stops = progress.stops;
    }
    return view;
  }

  /** Active operators for the sitemap and the operator links: name and page slug only. */
  async operatorList(): Promise<Array<{ name: string; slug: string }>> {
    const operators = await this.connection
      .collection<{ displayName?: string; companyName?: string }>('operators')
      .find(
        { status: 'ACTIVE', $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] },
        { projection: { displayName: 1, companyName: 1 } },
      )
      .limit(500)
      .toArray();
    return operators
      .map((o) => o.displayName || o.companyName || '')
      .filter(Boolean)
      .map((name) => ({ name, slug: slugOf(name) }))
      .filter((o) => o.slug)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Operator page: only active operators, with numbers counted from their real buses and routes. */
  async operatorPage(slugText: string): Promise<OperatorPageView> {
    const slug = slugOf(slugText);
    const operators = await this.connection
      .collection<{
        _id: Types.ObjectId;
        displayName?: string;
        companyName?: string;
        status: string;
        deletedAt?: Date | null;
      }>('operators')
      .find(
        { status: 'ACTIVE', $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] },
        { projection: { displayName: 1, companyName: 1 } },
      )
      .toArray();
    const op = operators.find((o) => slugOf(o.displayName || o.companyName || '') === slug);
    if (!op || !slug) throw new ApiException('RESOURCE_NOT_FOUND', 'This operator does not exist.');
    const live = { $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] };
    const [buses, routes] = await Promise.all([
      this.connection
        .collection<{ amenities?: string[] }>('buses')
        .find({ operatorId: op._id, status: 'ACTIVE', ...live }, { projection: { amenities: 1 } })
        .toArray(),
      this.connection
        .collection('routes')
        .countDocuments({
          operatorId: op._id,
          status: 'ACTIVE',
          isDeleted: { $ne: true },
          ...live,
        }),
    ]);
    const amenities = [
      ...new Set(buses.flatMap((b) => (Array.isArray(b.amenities) ? b.amenities : []))),
    ].sort();
    return {
      id: op._id.toHexString(),
      name: op.displayName || op.companyName || '',
      slug,
      fleetSize: buses.length,
      routesServed: routes,
      amenities,
    };
  }

  /** The refund table customers are sold under today (the same slabs the refund maths uses). */
  async refundSlabs(): Promise<{ slabs: RefundSlabView[] }> {
    const rows = await this.connection
      .collection<{ hoursBefore: number; refundPct: number; deletedAt?: Date | null }>(
        'refund_slabs',
      )
      .find({ $or: [{ deletedAt: null }, { deletedAt: { $exists: false } }] })
      .toArray();
    return {
      slabs: rows
        .map((s) => ({ hoursBefore: s.hoursBefore, refundPct: s.refundPct }))
        .sort((a, b) => b.hoursBefore - a.hoursBefore),
    };
  }
}
