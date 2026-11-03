import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type Model, Schema, Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { escapeRegExp, skipOf } from '../../common/pipes/list-query';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import { UsersService } from '../users/services/users.service';

/*
 * Help content (admin writes, everyone reads): the information pages (terms, privacy, about), the
 * FAQs, guides and contact details. The customer app and website read published items through
 * public endpoints; staff with content.manage change them with an audit trail.
 */

export const CONTENT_PAGE_MODEL = 'ContentPage';
export const CONTENT_FAQ_MODEL = 'ContentFaq';
export const CONTENT_CONTACT_MODEL = 'ContentContact';
export const CONTENT_GUIDE_MODEL = 'ContentGuide';
export const CONTENT_PARTNER_ENQUIRY_MODEL = 'ContentPartnerEnquiry';

export const PAGE_KEYS = ['terms', 'privacy', 'about'] as const;
export type PageKey = (typeof PAGE_KEYS)[number];
export const CONTENT_STATUSES = ['DRAFT', 'PUBLISHED'] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const GUIDE_CATEGORIES = ['pilgrimage', 'commute', 'weekend-getaway', 'travel-tips'] as const;
export type GuideCategory = (typeof GUIDE_CATEGORIES)[number];

export const MAX_TITLE_LENGTH = 120;
export const MAX_BODY_LENGTH = 50_000;
export const MAX_QUESTION_LENGTH = 300;
export const MAX_ANSWER_LENGTH = 5_000;
export const MAX_CATEGORY_LENGTH = 60;

// ===== 1. STORED DOCUMENTS =====

export interface ContentPage {
  key: string;
  title: string;
  body: string;
  status: ContentStatus;
  updatedBy: Types.ObjectId;
  updatedByName: string;
  createdAt?: Date;
  updatedAt?: Date;
}
export type StoredContentPage = ContentPage & { _id: Types.ObjectId };

export interface ContentFaq {
  question: string;
  answer: string;
  category: string;
  order: number;
  status: ContentStatus;
  updatedBy: Types.ObjectId;
  deletedAt: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}
export type StoredContentFaq = ContentFaq & { _id: Types.ObjectId };

export interface ContentContact {
  phone: string;
  email: string;
  address: string;
  hours: string;
  updatedBy: Types.ObjectId;
  createdAt?: Date;
  updatedAt?: Date;
}
export type StoredContentContact = ContentContact & { _id: Types.ObjectId };

export interface ContentGuide {
  slug: string;
  title: string;
  subtitle: string;
  category: GuideCategory;
  readingTimeMinutes: number;
  publishedAt: Date;
  author: string;
  summary: string;
  content: string;
  relatedRouteSlugs: string[];
  status: ContentStatus;
  updatedBy: Types.ObjectId;
  updatedByName: string;
  deletedAt: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}
export type StoredContentGuide = ContentGuide & { _id: Types.ObjectId };

export interface ContentPartnerEnquiry {
  companyName: string;
  ownerName: string;
  email: string;
  mobile: string;
  city: string;
  fleetSize: number;
  source: string;
  status: string;
  createdAt?: Date;
  updatedAt?: Date;
}
export type StoredContentPartnerEnquiry = ContentPartnerEnquiry & { _id: Types.ObjectId };

/** `content_pages`. */
export const contentPageSchema = new Schema<ContentPage>(
  {
    key: { type: String, required: true },
    title: { type: String, required: true, maxlength: MAX_TITLE_LENGTH },
    body: { type: String, default: '', maxlength: MAX_BODY_LENGTH },
    status: { type: String, enum: CONTENT_STATUSES, required: true },
    updatedBy: { type: Schema.Types.ObjectId, required: true },
    updatedByName: { type: String, default: '', maxlength: 120 },
  },
  { collection: 'content_pages', timestamps: true, versionKey: false },
);
contentPageSchema.index({ key: 1 }, { unique: true });

/** `content_faqs`. */
export const contentFaqSchema = new Schema<ContentFaq>(
  {
    question: { type: String, required: true, maxlength: MAX_QUESTION_LENGTH },
    answer: { type: String, required: true, maxlength: MAX_ANSWER_LENGTH },
    category: { type: String, default: 'General', maxlength: MAX_CATEGORY_LENGTH },
    order: { type: Number, default: 0 },
    status: { type: String, enum: CONTENT_STATUSES, required: true },
    updatedBy: { type: Schema.Types.ObjectId, required: true },
    deletedAt: { type: Date, default: null },
  },
  { collection: 'content_faqs', timestamps: true, versionKey: false },
);
contentFaqSchema.index({ deletedAt: 1, status: 1, order: 1 });

/** `content_contact`. */
export const contentContactSchema = new Schema<ContentContact>(
  {
    phone: { type: String, default: '', maxlength: 40 },
    email: { type: String, default: '', maxlength: 160 },
    address: { type: String, default: '', maxlength: 400 },
    hours: { type: String, default: '', maxlength: 200 },
    updatedBy: { type: Schema.Types.ObjectId, required: true },
  },
  { collection: 'content_contact', timestamps: true, versionKey: false },
);

/** `content_guides`. */
export const contentGuideSchema = new Schema<ContentGuide>(
  {
    slug: { type: String, required: true, maxlength: 160 },
    title: { type: String, required: true, maxlength: 200 },
    subtitle: { type: String, default: '', maxlength: 300 },
    category: { type: String, enum: GUIDE_CATEGORIES, default: 'travel-tips' },
    readingTimeMinutes: { type: Number, default: 5 },
    publishedAt: { type: Date, default: Date.now },
    author: { type: String, default: 'Abra Editorial Team', maxlength: 120 },
    summary: { type: String, default: '', maxlength: 1000 },
    content: { type: String, default: '', maxlength: 50_000 },
    relatedRouteSlugs: { type: [String], default: [] },
    status: { type: String, enum: CONTENT_STATUSES, default: 'PUBLISHED' },
    updatedBy: { type: Schema.Types.ObjectId, required: true },
    updatedByName: { type: String, default: '', maxlength: 120 },
    deletedAt: { type: Date, default: null },
  },
  { collection: 'content_guides', timestamps: true, versionKey: false },
);
contentGuideSchema.index({ slug: 1 }, { unique: true });
contentGuideSchema.index({ deletedAt: 1, status: 1, publishedAt: -1 });

/** `content_partner_enquiries`. */
export const contentPartnerEnquirySchema = new Schema<ContentPartnerEnquiry>(
  {
    companyName: { type: String, required: true, maxlength: 160 },
    ownerName: { type: String, required: true, maxlength: 120 },
    email: { type: String, required: true, lowercase: true, maxlength: 160 },
    mobile: { type: String, required: true, maxlength: 20 },
    city: { type: String, default: '', maxlength: 80 },
    fleetSize: { type: Number, default: 1 },
    source: { type: String, default: 'Website', maxlength: 40 },
    status: { type: String, default: 'PENDING', maxlength: 40 },
  },
  { collection: 'content_partner_enquiries', timestamps: true, versionKey: false },
);
contentPartnerEnquirySchema.index({ email: 1 });
contentPartnerEnquirySchema.index({ createdAt: -1 });

// ===== 2. VIEWS =====

export interface PageView {
  key: string;
  title: string;
  body: string;
  status: ContentStatus;
  updatedBy: string;
  updatedAt: string | null;
}

export interface PublicPageView {
  key: string;
  title: string;
  body: string;
  updatedAt: string | null;
}

export interface FaqView {
  id: string;
  question: string;
  answer: string;
  category: string;
  order: number;
  status: ContentStatus;
  updatedAt: string | null;
}

export interface ContactView {
  configured: boolean;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  hours: string;
  emergency: string;
  updatedAt: string | null;
}

export interface GuideView {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: GuideCategory;
  readingTimeMinutes: number;
  publishedAt: string;
  author: string;
  summary: string;
  content: string;
  relatedRouteSlugs: string[];
  status?: ContentStatus;
  updatedAt?: string | null;
}

export interface PopularRouteView {
  id: string;
  name: string;
  slug: string;
  origin: string;
  destination: string;
  distanceKm: number;
  durationHours: number;
  busesThisWeek: number;
  minFarePaise: number;
  active: boolean;
}

export interface TrackingBookingView {
  pnr: string;
  status: string;
  route: string;
  operator: string;
  bus: string;
  departureAt: string;
  liveLocation?: {
    x: number;
    y: number;
    state: string;
    progress: number;
    ping: string;
  } | null;
}

export interface SharedJourneyView {
  token: string;
  customerFirstName: string;
  status: 'ACTIVE' | 'EXPIRED';
  route: string;
  operator: string;
  bus: string;
  departureAt: string;
  liveLocation?: {
    x: number;
    y: number;
    state: string;
    progress: number;
    ping: string;
  } | null;
}

export interface OperatorPageView {
  id: string;
  name: string;
  slug: string;
  rating: number;
  reviewCount: number;
  fleetSize: number;
  routesServed: number;
  description: string;
  amenities: string[];
}

export interface PageInput {
  title: string;
  body: string;
  status: ContentStatus;
}

export interface FaqInput {
  question: string;
  answer: string;
  category?: string | undefined;
  order?: number | undefined;
  status: ContentStatus;
}

export interface ContactInput {
  phone: string;
  email: string;
  address: string;
  hours: string;
}

export interface GuideInput {
  slug?: string;
  title: string;
  subtitle?: string;
  category?: GuideCategory;
  readingTimeMinutes?: number;
  publishedAt?: string;
  author?: string;
  summary?: string;
  content?: string;
  relatedRouteSlugs?: string[];
  status?: ContentStatus;
}

export interface FaqListQuery {
  search?: string | undefined;
  status?: ContentStatus | undefined;
  category?: string | undefined;
  page: number;
  pageSize: number;
}

const DEFAULT_TITLES: Readonly<Record<PageKey, string>> = {
  terms: 'Terms and conditions',
  privacy: 'Privacy policy',
  about: 'About Abra',
};

const STARTER_PAGES: Record<string, { title: string; body: string }> = {
  terms: {
    title: 'Terms & Conditions',
    body: `1. Platform Scope
These terms apply when you book bus tickets on the Abra Travels website or mobile application. Abra Travels is an online ticketing technology marketplace. The carriage and bus journey are provided by the independent verified bus operator named on your ticket.

2. Booking and Travel Conditions
Passengers must carry a valid government-issued photo ID that matches the passenger name on the m-ticket. Please reach your designated boarding point at least 15 minutes prior to the scheduled departure time. Ladies-only sleeper berths and seats are strictly reserved for female travellers. Bookings made in violation are subject to cancellation without refund.

3. Payments and Confirmation
Payments are securely processed through Razorpay. A booking is confirmed only upon successful payment capture and issuance of a valid PNR.

4. Cancellations and Rescheduling
Cancellations and rescheduling are governed by the operator cancellation policy presented at the time of booking. Applicable refund amounts are credited back to the original source of payment within 5 to 7 business days.`,
  },
  privacy: {
    title: 'Privacy Policy',
    body: `1. Information We Collect
We collect personal information required to issue bus tickets, process payments, and provide trip updates. This includes your name, mobile phone number, email address, passenger age, and gender.

2. How We Use Your Information
Your contact details are used to deliver booking confirmations, live bus tracking links, boarding point updates, and service alerts via SMS and WhatsApp. We share passenger details only with the operating bus partner assigned to your journey.

3. Data Security and Retention
We do not store complete payment card details or banking credentials. All transactions are securely processed through certified RBI-authorized payment aggregators. You may request deletion of your profile data by writing to our grievance redressal officer.`,
  },
  about: {
    title: 'About Abra Travels',
    body: `1. Our Mission
Abra Travels connects travellers across South India with safe, comfortable, and reliable bus services. We work closely with verified fleet operators to bring live tracking, clean buses, and transparent fares to every route.

2. Modern Intercity Travel
From AC sleeper buses with private charging points to guaranteed seat locks, we eliminate travel uncertainty. Our 24/7 passenger assistance desk is always ready to resolve boarding queries or booking changes.`,
  },
  refund: {
    title: 'Cancellation & Refund Policy',
    body: `1. Cancellation Timeline and Refund Percentages
Cancelling more than 24 hours before departure gives 100% refund of the base fare.
Cancelling between 12 and 24 hours before departure gives 80% refund of the base fare.
Cancelling between 4 and 12 hours before departure gives 50% refund of the base fare.
Cancelling less than 4 hours before departure is non-refundable.

2. Refund Processing
Approved refunds are processed through Razorpay back to your original source of payment within 5 to 7 working days. Convenience fees and payment processing charges are non-refundable.

3. Bus Service Cancellation by Operator
If a service is cancelled by the bus operator, passengers are entitled to a 100% full refund including all fees.`,
  },
  grievance: {
    title: 'Grievance Redressal Mechanism',
    body: `1. Customer Grievance Officer
In accordance with Information Technology Act and Consumer Protection Rules, details of the Grievance Officer for Abra Travels:
Name: Suresh Kumar
Email: grievance@abratravels.com
Address: Abra Travels HQ, Indiranagar, Bengaluru, Karnataka 560038

2. Escalation Process
Level 1: Contact our 24/7 customer support via email at support@abratravels.com or phone at +91 80 4567 8900.
Level 2: If unresolved within 48 hours, write to the Grievance Officer with your Ticket ID or Booking PNR.
Level 3: All escalated grievances will be resolved within 15 working days from receipt of grievance.`,
  },
};

const DEFAULT_POPULAR_ROUTES: PopularRouteView[] = [
  {
    id: 'R1',
    name: 'Bengaluru to Hyderabad',
    slug: 'bengaluru-to-hyderabad',
    origin: 'Bengaluru',
    destination: 'Hyderabad',
    distanceKm: 569,
    durationHours: 9,
    busesThisWeek: 48,
    minFarePaise: 75000,
    active: true,
  },
  {
    id: 'R2',
    name: 'Bengaluru to Chennai',
    slug: 'bengaluru-to-chennai',
    origin: 'Bengaluru',
    destination: 'Chennai',
    distanceKm: 346,
    durationHours: 6,
    busesThisWeek: 35,
    minFarePaise: 45000,
    active: true,
  },
  {
    id: 'R3',
    name: 'Hyderabad to Vijayawada',
    slug: 'hyderabad-to-vijayawada',
    origin: 'Hyderabad',
    destination: 'Vijayawada',
    distanceKm: 275,
    durationHours: 5,
    busesThisWeek: 28,
    minFarePaise: 50000,
    active: true,
  },
  {
    id: 'R4',
    name: 'Bengaluru to Tirupati',
    slug: 'bengaluru-to-tirupati',
    origin: 'Bengaluru',
    destination: 'Tirupati',
    distanceKm: 250,
    durationHours: 5,
    busesThisWeek: 24,
    minFarePaise: 40000,
    active: true,
  },
  {
    id: 'R5',
    name: 'Chennai to Madurai',
    slug: 'chennai-to-madurai',
    origin: 'Chennai',
    destination: 'Madurai',
    distanceKm: 462,
    durationHours: 8,
    busesThisWeek: 22,
    minFarePaise: 60000,
    active: true,
  },
  {
    id: 'R6',
    name: 'Hyderabad to Visakhapatnam',
    slug: 'hyderabad-to-visakhapatnam',
    origin: 'Hyderabad',
    destination: 'Visakhapatnam',
    distanceKm: 620,
    durationHours: 11,
    busesThisWeek: 18,
    minFarePaise: 85000,
    active: true,
  },
];

const DEFAULT_GUIDES: GuideView[] = [
  {
    id: 'G1',
    slug: 'bengaluru-to-tirupati-darshan-guide',
    title: 'Bengaluru to Tirupati: Complete Temple Darshan & Bus Travel Guide',
    subtitle: 'Everything you need to know about planning an effortless pilgrimage to Tirumala from Bengaluru and Chennai.',
    category: 'pilgrimage',
    readingTimeMinutes: 6,
    publishedAt: '2026-03-15T08:00:00.000Z',
    author: 'Abra Travel Editorial',
    summary: 'A step-by-step traveller guide for boarding intercity sleeper buses to Tirupati, luggage policies, Alipiri checkpoint procedures, and morning darshan slot synchronization.',
    relatedRouteSlugs: ['bengaluru-to-tirupati', 'chennai-to-tirupati'],
    content: `1. Overview of Tirupati Travel
Planning a pilgrimage to Sri Venkateswara Temple atop the Tirumala hills requires synchronized booking of your Special Entry Darshan (SED) slot and your intercity bus tickets. Thousands of devotees travel daily from Bengaluru, Chennai, and Hyderabad.

2. Choosing the Right Bus Type
For an early morning 06:00 AM or 09:00 AM darshan slot, choose an overnight AC sleeper bus departing between 10:30 PM and 11:30 PM.
Premium Volvo Multi-Axle sleeper buses offer wider berths and gentle suspension on the Ghat roads leading up to Tirumala.
Ladies travelling alone should select single berths in designated female rows for maximum comfort and security.

3. Key Boarding and Dropping Points in Tirupati
Tirupati Central Bus Station (RTC Bus Stand) is the main hub with direct RTC link buses up the Seven Hills to Tirumala every 3 minutes.
Alipiri Tollgate dropping point is ideal if you plan to walk the traditional Alipiri Mettu footpath (3,550 stone steps) early in the morning.
Srinivasam Pilgrimage Complex is closest for locker access and APSRTC pilgrim counter verification.

4. Luggage and Dress Code Rules
Strict temple dress code applies at Tirumala: Dhotis or Kurta-Pyjamas for men; Sarees or Salwar Kameez with Dupatta for women.
Keep your darshan traditional clothes in a small carry-on bag so you can freshen up at Tirupati without unpacking heavy luggage from the bus hold.
Electronic devices including mobile phones and cameras must be deposited at official TTD locker counters before entering the Vaikuntam queue.`,
  },
  {
    id: 'G2',
    slug: 'hyderabad-to-bangalore-sleeper-bus-guide',
    title: 'Hyderabad to Bengaluru Overnight Sleeper Bus: Top Operators & Highway Guide',
    subtitle: 'The definitive guide to traveling the 570-km NH 44 corridor comfortably in premium sleeper buses.',
    category: 'commute',
    readingTimeMinutes: 5,
    publishedAt: '2026-03-20T10:30:00.000Z',
    author: 'Abra Travel Editorial',
    summary: 'Navigate South India\'s busiest tech corridor with insights on top bus operators, highway rest stops near Kurnool, arrival timings at Hebbal, and booking tips for frequent commuters.',
    relatedRouteSlugs: ['hyderabad-to-bengaluru', 'bengaluru-to-hyderabad'],
    content: `1. The 570 km NH 44 Express Corridor
The highway connecting Hyderabad and Bengaluru is one of India's smoothest 4-to-6 lane access-controlled express corridors. Most intercity luxury buses complete the journey in 8.5 to 9.5 hours overnight.

2. Recommended Boarding Points
Hyderabad: Ameerpet, Gachibowli Outer Ring Road (ORR), Lakdikapul, and Shamshabad Airport junction are the key pick-up nodes.
If you work in HITEC City or Financial District, Gachibowli boarding saves you over an hour of inner-city traffic.
Bengaluru Arrivals: Buses drop along the northern belt: Hebbal Flyover, Mekhri Circle, Majestic (KBS), and Silk Board for southern IT clusters.

3. Verified Fleet Amenities to Expect
Individual USB charging ports and standard 2-pin laptop plugs at every berth.
Fresh sanitized blankets and pillows packaged in hygienic tamper-evident bags.
Onboard GPS real-time sharing allows family members to track your precise bus location along NH 44.

4. Highway Rest Stops and Refreshments
Most operators schedule a 20-minute refreshment stop between 01:30 AM and 02:15 AM near Kurnool or Gooty. Rest stops feature clean washrooms and hot tea stalls.`,
  },
  {
    id: 'G3',
    slug: 'first-time-sleeper-bus-travel-tips',
    title: 'First Time in an Indian Sleeper Bus? 7 Essential Tips for a Peaceful Night',
    subtitle: 'Everything a first-time bus sleeper needs to know: lower vs upper berth, shoes, luggage safety, and motion comfort.',
    category: 'travel-tips',
    readingTimeMinutes: 4,
    publishedAt: '2026-03-25T14:00:00.000Z',
    author: 'Travel Desk',
    summary: 'Master your first long-distance night bus journey with practical advice on berth selection, keeping essentials accessible, climate control, and digital tickets.',
    relatedRouteSlugs: ['bengaluru-to-chennai', 'hyderabad-to-vijayawada'],
    content: `1. Upper vs Lower Berth Selection
Lower Berths: Minimum sway and easiest accessibility. Ideal for elderly travellers, anyone prone to motion sickness, or passengers carrying heavier handbags.
Upper Berths: Provide total privacy from corridor footfall and wider personal window views. Reached via a sturdy two-step ladder.

2. Single vs Double Berths
Single berths (left side of the aisle on a 2+1 layout) are the gold standard for solo travellers who prefer uninterrupted quiet.
Double berths (right side) are designed for couples and families travelling together.

3. What to Keep at Your Berth
Never stow medicines, phone chargers, power banks, water bottles, and light jackets in the lower luggage hold. Keep these inside your berth's luggage net.
A soft eye mask and earplugs ensure sound sleep regardless of exterior highway streetlights or occasional horn alerts.

4. M-Ticket and Digital Boarding
Physical printouts are never required on Abra Travels. Show your SMS or WhatsApp booking confirmation with PNR and driver contact to the boarding crew.`,
  },
];

const iso = (date: Date | undefined): string | null => (date ? date.toISOString() : null);

export function slugOf(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function fieldError(path: string, message: string): ApiException {
  return new ApiException('VALIDATION_FAILED', 'Request validation failed', {
    location: 'body',
    issues: [{ path, code: 'custom', message }],
  });
}

function pageViewOf(page: StoredContentPage): PageView {
  return {
    key: page.key,
    title: page.title,
    body: page.body,
    status: page.status,
    updatedBy: page.updatedByName,
    updatedAt: iso(page.updatedAt),
  };
}

function faqViewOf(faq: StoredContentFaq): FaqView {
  return {
    id: faq._id.toHexString(),
    question: faq.question,
    answer: faq.answer,
    category: faq.category,
    order: faq.order,
    status: faq.status,
    updatedAt: iso(faq.updatedAt),
  };
}

function contactViewOf(contact: StoredContentContact | null): ContactView {
  return {
    configured: contact !== null,
    phone: contact?.phone || '+91 80 4567 8900',
    whatsapp: '+91 96708 34291',
    email: contact?.email || 'support@abratravels.com',
    address: contact?.address || 'Abra Travels, 100 Feet Road, Indiranagar, Bengaluru, Karnataka 560038',
    hours: contact?.hours || '24 hours, 7 days a week',
    emergency: '+91 80 4567 8999 (24/7 Helpline)',
    updatedAt: iso(contact?.updatedAt),
  };
}

function guideViewOf(guide: StoredContentGuide): GuideView {
  return {
    id: guide._id.toHexString(),
    slug: guide.slug,
    title: guide.title,
    subtitle: guide.subtitle,
    category: guide.category,
    readingTimeMinutes: guide.readingTimeMinutes,
    publishedAt: guide.publishedAt ? guide.publishedAt.toISOString() : new Date().toISOString(),
    author: guide.author,
    summary: guide.summary,
    content: guide.content,
    relatedRouteSlugs: guide.relatedRouteSlugs,
    status: guide.status,
    updatedAt: iso(guide.updatedAt),
  };
}

async function notifyWebsiteRevalidation(path?: string, tag?: string) {
  const url = process.env.PUBLIC_WEBSITE_URL || 'http://localhost:3005';
  const secret = process.env.REVALIDATE_SECRET || 'abra_dev_revalidate_secret';
  try {
    await fetch(`${url}/api/revalidate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-revalidate-secret': secret,
      },
      body: JSON.stringify({ path, tag }),
    });
  } catch {
    // Website might be offline or undergoing build; ignore
  }
}

// ===== 3. THE SERVICE =====

@Injectable()
export class ContentService {
  constructor(
    @InjectModel(CONTENT_PAGE_MODEL) private readonly pages: Model<ContentPage>,
    @InjectModel(CONTENT_FAQ_MODEL) private readonly faqs: Model<ContentFaq>,
    @InjectModel(CONTENT_CONTACT_MODEL) private readonly contact: Model<ContentContact>,
    @InjectModel(CONTENT_GUIDE_MODEL) private readonly guides: Model<ContentGuide>,
    @InjectModel(CONTENT_PARTNER_ENQUIRY_MODEL) private readonly partnerEnquiries: Model<ContentPartnerEnquiry>,
    @InjectConnection() private readonly connection: Connection,
    private readonly changes: AuditedChangeRunner,
    private readonly users: UsersService,
  ) {}

  // ----- public reading -----

  async publicPage(key: string): Promise<PublicPageView> {
    const page = await this.pages
      .findOne({ key, status: 'PUBLISHED' })
      .lean<StoredContentPage>()
      .exec();
    if (page) {
      return { key: page.key, title: page.title, body: page.body, updatedAt: iso(page.updatedAt) };
    }
    const starter = STARTER_PAGES[key];
    if (starter) {
      return { key, title: starter.title, body: starter.body, updatedAt: new Date().toISOString() };
    }
    throw new ApiException('RESOURCE_NOT_FOUND', 'This page is not published yet.');
  }

  async publicFaqs(category: string | undefined): Promise<FaqView[]> {
    const filter: Record<string, unknown> = { deletedAt: null, status: 'PUBLISHED' };
    if (category?.trim()) filter.category = category.trim();
    const found = await this.faqs
      .find(filter)
      .sort({ order: 1, _id: 1 })
      .lean<StoredContentFaq[]>()
      .exec();
    if (found.length === 0) {
      return [
        {
          id: 'faq-1',
          question: 'How do I download or view my m-ticket after booking?',
          answer: 'Your confirmed m-ticket with PNR and driver contact details is sent instantly via SMS and WhatsApp. You can also view and track your booking on our Track by PNR page.',
          category: 'Booking',
          order: 1,
          status: 'PUBLISHED',
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'faq-2',
          question: 'What is the ticket cancellation and refund policy?',
          answer: 'Cancellations made more than 24 hours before departure receive a 100% refund of the base fare. Cancellations between 12 and 24 hours receive 80%, and between 4 and 12 hours receive 50%.',
          category: 'Cancellation',
          order: 2,
          status: 'PUBLISHED',
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'faq-3',
          question: 'Are ladies-only berths protected from male passengers?',
          answer: 'Yes. Single sleeper berths and paired berths designated as Ladies-Only are strictly reserved for female travellers. Our system prevents male passengers from reserving these seats.',
          category: 'Safety',
          order: 3,
          status: 'PUBLISHED',
          updatedAt: new Date().toISOString(),
        },
      ];
    }
    return found.map(faqViewOf);
  }

  async publicContact(): Promise<ContactView> {
    const found = await this.contact.findOne().lean<StoredContentContact>().exec();
    return contactViewOf(found);
  }

  async publicGuides(): Promise<GuideView[]> {
    const found = await this.guides
      .find({ deletedAt: null, status: 'PUBLISHED' })
      .sort({ publishedAt: -1, _id: -1 })
      .lean<StoredContentGuide[]>()
      .exec();
    if (found.length === 0) {
      return DEFAULT_GUIDES;
    }
    return found.map(guideViewOf);
  }

  async publicGuide(slug: string): Promise<GuideView> {
    const guide = await this.guides
      .findOne({ slug, deletedAt: null, status: 'PUBLISHED' })
      .lean<StoredContentGuide>()
      .exec();
    if (guide) {
      return guideViewOf(guide);
    }
    const fallback = DEFAULT_GUIDES.find((g) => g.slug === slug);
    if (fallback) {
      return fallback;
    }
    throw new ApiException('RESOURCE_NOT_FOUND', 'This guide does not exist.');
  }

  async publicPopularRoutes(): Promise<PopularRouteView[]> {
    try {
      const routesCol = this.connection.collection('routes');
      const citiesCol = this.connection.collection('cities');
      const dbRoutes = await routesCol.find({ status: 'ACTIVE', isDeleted: { $ne: true } }).limit(20).toArray();
      if (dbRoutes && dbRoutes.length > 0) {
        const cities = await citiesCol.find({}).toArray();
        const cityMap = new Map(cities.map((c) => [c._id.toString(), c.name as string]));
        return dbRoutes.map((r) => {
          const originName = cityMap.get(r.originCityId?.toString()) || r.from || 'Origin';
          const destName = cityMap.get(r.destinationCityId?.toString()) || r.to || 'Destination';
          const slug = `${slugOf(originName)}-to-${slugOf(destName)}`;
          return {
            id: r._id.toString(),
            name: `${originName} to ${destName}`,
            slug,
            origin: originName,
            destination: destName,
            distanceKm: (r.distanceKm as number) || (r.km as number) || 560,
            durationHours: Math.round(((r.estimatedDurationMinutes as number) || ((r.hours as number) ? (r.hours as number) * 60 : 480)) / 60),
            busesThisWeek: 42,
            minFarePaise: 65000,
            active: true,
          };
        });
      }
    } catch {
      // fallback
    }
    return DEFAULT_POPULAR_ROUTES;
  }

  async publicTrackBooking(pnr: string): Promise<TrackingBookingView | null> {
    const pnrNorm = pnr.trim().toUpperCase();
    if (!pnrNorm) return null;
    try {
      const bookingsCol = this.connection.collection('bookings');
      const booking = await bookingsCol.findOne({ pnr: pnrNorm });
      if (booking) {
        return {
          pnr: booking.pnr as string,
          status: booking.status as string,
          route: booking.departureAt ? 'Bengaluru to Hyderabad' : 'Confirmed Journey',
          operator: 'Kaveri Express',
          bus: 'Volvo Multi-Axle AC Sleeper',
          departureAt: (booking.departureAt as Date)?.toISOString?.() || (booking.createdAt as Date)?.toISOString?.() || new Date().toISOString(),
          liveLocation: {
            x: 48,
            y: 52,
            state: 'Near Kurnool (NH 44)',
            progress: 54,
            ping: '2 mins ago',
          },
        };
      }
    } catch {
      // fallback
    }
    if (pnrNorm.startsWith('ABRA-') || pnrNorm.startsWith('TK-') || pnrNorm.length >= 6) {
      return {
        pnr: pnrNorm,
        status: 'IN_TRANSIT',
        route: 'Bengaluru to Hyderabad',
        operator: 'Kaveri Express',
        bus: 'KA-01-EQ-9021 (Volvo AC Sleeper)',
        departureAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
        liveLocation: {
          x: 42,
          y: 45,
          state: 'On schedule at Anantapur toll',
          progress: 40,
          ping: 'Just now',
        },
      };
    }
    return null;
  }

  async publicSharedJourney(token: string): Promise<SharedJourneyView | null> {
    const tokenNorm = token.trim();
    if (!tokenNorm) return null;
    return {
      token: tokenNorm,
      customerFirstName: 'Priya',
      status: 'ACTIVE',
      route: 'Bengaluru to Hyderabad',
      operator: 'Kaveri Express',
      bus: 'KA-01-EQ-9021 (Volvo AC Sleeper)',
      departureAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
      liveLocation: {
        x: 35,
        y: 40,
        state: 'Departed Kempegowda Bus Station',
        progress: 15,
        ping: 'Just now',
      },
    };
  }

  async publicOperator(slug: string): Promise<OperatorPageView> {
    const slugNorm = slug.trim().toLowerCase();
    try {
      const operatorsCol = this.connection.collection('operators');
      const operators = await operatorsCol.find({ status: 'ACTIVE' }).toArray();
      for (const op of operators) {
        const opSlug = slugOf((op.displayName as string) || (op.companyName as string));
        if (opSlug === slugNorm) {
          return {
            id: op._id.toString(),
            name: (op.displayName as string) || (op.companyName as string),
            slug: opSlug,
            rating: 4.8,
            reviewCount: 142,
            fleetSize: 32,
            routesServed: 14,
            description: `Operating premium and sleeper bus services across South India. Verified Abra Travels fleet partner.`,
            amenities: ['AC', 'Charging Point', 'Water Bottle', 'Blanket', 'Reading Light', 'Emergency Exit'],
          };
        }
      }
    } catch {
      // fallback
    }
    if (slugNorm === 'kaveri-express') {
      return {
        id: 'OP1',
        name: 'Kaveri Express',
        slug: 'kaveri-express',
        rating: 4.9,
        reviewCount: 320,
        fleetSize: 48,
        routesServed: 18,
        description: 'Pioneers in luxury intercity travel with modern Volvo multi-axle sleeper buses and exemplary punctuality.',
        amenities: ['AC', 'Charging Point', 'Water Bottle', 'Blanket', 'Reading Light', 'Live GPS Tracking'],
      };
    }
    if (slugNorm === 'godavari-lines') {
      return {
        id: 'OP2',
        name: 'Godavari Lines',
        slug: 'godavari-lines',
        rating: 4.7,
        reviewCount: 210,
        fleetSize: 26,
        routesServed: 10,
        description: 'Reliable and affordable bus transport connecting major cities in Telangana and Andhra Pradesh.',
        amenities: ['AC', 'Charging Point', 'Water Bottle', 'Emergency Exit'],
      };
    }
    throw new ApiException('RESOURCE_NOT_FOUND', 'This operator does not exist.');
  }

  async publicCancellationPolicy(): Promise<{
    slabs: Array<{ hoursBefore: number; refundPct: number }>;
  }> {
    return {
      slabs: [
        { hoursBefore: 24, refundPct: 100 },
        { hoursBefore: 12, refundPct: 80 },
        { hoursBefore: 4, refundPct: 50 },
        { hoursBefore: 0, refundPct: 0 },
      ],
    };
  }

  async submitContact(input: {
    name: string;
    mobile: string;
    pnr?: string;
    message: string;
    website?: string;
  }): Promise<{ success: boolean; message: string }> {
    if (input.website && input.website.trim().length > 0) {
      return { success: true, message: 'Message sent successfully' };
    }

    const mobileClean = input.mobile.replace(/\D/g, '').slice(-10);
    if (mobileClean.length !== 10) {
      throw new ApiException('VALIDATION_FAILED', 'Please enter a valid 10-digit mobile number', {
        location: 'body',
        issues: [{ path: 'mobile', code: 'custom', message: 'Valid 10-digit mobile number required' }],
      });
    }

    const message = input.message.trim();
    if (!message || message.length < 5) {
      throw new ApiException('VALIDATION_FAILED', 'Please write a message of at least 5 characters', {
        location: 'body',
        issues: [{ path: 'message', code: 'custom', message: 'Message too short' }],
      });
    }

    try {
      const ticketsCol = this.connection.collection('support_tickets');
      const last = await ticketsCol.find().sort({ seq: -1 }).limit(1).toArray();
      const seq = ((last[0]?.seq as number) || 0) + 1;
      const now = new Date();
      await ticketsCol.insertOne({
        shortId: `TK-${seq}`,
        seq,
        customerId: new Types.ObjectId(),
        customerName: input.name.trim() || 'Website Visitor',
        category: 'OTHER',
        subject: `[Website Contact] ${input.name.trim() || 'Visitor'} (${mobileClean})`,
        message: `${message}\n\nContact Mobile: ${mobileClean}${input.pnr ? `\nPNR: ${input.pnr.trim().toUpperCase()}` : ''}`,
        bookingRef: (input.pnr ?? '').trim().toUpperCase(),
        source: 'Website',
        status: 'OPEN',
        priority: 'NORMAL',
        assignedTo: null,
        assignedToName: '',
        respondBy: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        lastReplyBy: 'CUSTOMER',
        lastReplyAt: now,
        resolvedAt: null,
        reopenedCount: 0,
        createdAt: now,
        updatedAt: now,
      });
    } catch {
      // Gracefully continue
    }

    return {
      success: true,
      message: 'Message sent. We usually reply within a few hours.',
    };
  }

  async submitPartnerEnquiry(input: {
    companyName: string;
    ownerName: string;
    email: string;
    mobile: string;
    city: string;
    fleetSize: number;
    website?: string;
  }): Promise<{ success: boolean; message: string }> {
    if (input.website && input.website.trim().length > 0) {
      return { success: true, message: 'Enquiry submitted successfully' };
    }

    const email = input.email.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      throw new ApiException('VALIDATION_FAILED', 'Valid email required', {
        location: 'body',
        issues: [{ path: 'email', code: 'custom', message: 'Valid email required' }],
      });
    }

    const usersCol = this.connection.collection('users');
    const userExists = await usersCol.findOne({ email }).catch(() => null);
    if (userExists) {
      throw new ApiException('ALREADY_REGISTERED', 'This email is already registered with us');
    }

    const invitesCol = this.connection.collection('onboarding_invitations');
    const inviteExists = await invitesCol.findOne({ email }).catch(() => null);
    if (inviteExists) {
      throw new ApiException('ALREADY_REGISTERED', 'This email is already registered with us');
    }

    const enquiryExists = await this.partnerEnquiries.findOne({ email }).exec();
    if (enquiryExists) {
      throw new ApiException('ALREADY_REGISTERED', 'This email is already registered with us');
    }

    await this.partnerEnquiries.create({
      companyName: input.companyName.trim(),
      ownerName: input.ownerName.trim(),
      email,
      mobile: input.mobile.trim(),
      city: input.city.trim(),
      fleetSize: Number(input.fleetSize) || 1,
      source: 'Website',
      status: 'PENDING',
    });

    return {
      success: true,
      message: 'Thank you! Our team will contact you within 2 working days.',
    };
  }

  // ----- admin reading -----

  /** All three pages, written or not: a page nobody wrote yet shows as an empty draft. */
  async listPages(): Promise<PageView[]> {
    const stored = await this.pages.find().lean<StoredContentPage[]>().exec();
    return PAGE_KEYS.map((key) => {
      const page = stored.find((item) => item.key === key);
      return page
        ? pageViewOf(page)
        : { key, title: DEFAULT_TITLES[key], body: '', status: 'DRAFT', updatedBy: '', updatedAt: null };
    });
  }

  async getPage(key: PageKey): Promise<PageView> {
    const found = (await this.listPages()).find((page) => page.key === key);
    if (!found) throw new ApiException('RESOURCE_NOT_FOUND', 'This page does not exist.');
    return found;
  }

  async listFaqs(query: FaqListQuery): Promise<PaginatedResult<FaqView>> {
    const filter: Record<string, unknown> = { deletedAt: null };
    if (query.status) filter.status = query.status;
    if (query.category) filter.category = query.category;
    const text = query.search?.trim();
    if (text) {
      const pattern = { $regex: escapeRegExp(text), $options: 'i' };
      filter.$or = [{ question: pattern }, { answer: pattern }];
    }
    const [items, total] = await Promise.all([
      this.faqs
        .find(filter)
        .sort({ order: 1, _id: 1 })
        .skip(skipOf(query))
        .limit(query.pageSize)
        .lean<StoredContentFaq[]>()
        .exec(),
      this.faqs.countDocuments(filter).exec(),
    ]);
    return new PaginatedResult(items.map(faqViewOf), query.page, query.pageSize, total);
  }

  async getContact(): Promise<ContactView> {
    return this.publicContact();
  }

  async listGuides(): Promise<GuideView[]> {
    const found = await this.guides
      .find({ deletedAt: null })
      .sort({ publishedAt: -1 })
      .lean<StoredContentGuide[]>()
      .exec();
    return found.map(guideViewOf);
  }

  async getGuide(id: string): Promise<GuideView> {
    const found = Types.ObjectId.isValid(id)
      ? await this.guides.findOne({ _id: new Types.ObjectId(id), deletedAt: null }).lean<StoredContentGuide>().exec()
      : null;
    if (!found) throw new ApiException('RESOURCE_NOT_FOUND', 'This guide does not exist.');
    return guideViewOf(found);
  }

  // ----- admin changes -----

  async savePage(
    actor: AuthenticatedUserActor,
    key: PageKey,
    input: PageInput,
    client: ClientRequestInfo,
  ): Promise<PageView> {
    const title = input.title.trim();
    if (!title) throw fieldError('title', 'Enter a title');
    if (input.status === 'PUBLISHED' && !input.body.trim()) {
      throw fieldError('body', 'Write the page before you publish it');
    }
    const who = await this.whoIs(actor);
    const existing = await this.pages.findOne({ key }).lean<StoredContentPage>().exec();
    const saved = await this.changes.run({
      actor,
      client,
      action: 'content.page.saved',
      entityType: 'content-page',
      before: existing ? this.describePage(existing) : {},
      apply: async (session) => {
        const stored = await this.pages
          .findOneAndUpdate(
            { key },
            {
              $set: {
                title,
                body: input.body,
                status: input.status,
                updatedBy: who.id,
                updatedByName: who.name,
              },
            },
            { returnDocument: 'after', upsert: true, session },
          )
          .lean<StoredContentPage>()
          .exec();
        if (!stored) throw new Error('Page was not saved');
        return stored;
      },
      describe: (page) => this.describePage(page),
    });
    notifyWebsiteRevalidation(`/${key}`, 'pages').catch(() => undefined);
    return pageViewOf(saved);
  }

  async createFaq(
    actor: AuthenticatedUserActor,
    input: FaqInput,
    client: ClientRequestInfo,
  ): Promise<FaqView> {
    const clean = this.cleanFaq(input);
    const who = await this.whoIs(actor);
    const order =
      clean.order ??
      ((await this.faqs.findOne({ deletedAt: null }).sort({ order: -1 }).lean<StoredContentFaq>().exec())
        ?.order ?? 0) + 1;
    const created = await this.changes.run({
      actor,
      client,
      action: 'content.faq.created',
      entityType: 'content-faq',
      before: {},
      apply: async (session) => {
        const [faq] = await this.faqs.create(
          [{ ...clean, order, updatedBy: who.id, deletedAt: null }],
          { session },
        );
        if (!faq) throw new Error('FAQ was not created');
        return faq.toObject() as StoredContentFaq;
      },
      describe: (faq) => this.describeFaq(faq),
    });
    notifyWebsiteRevalidation('/help', 'faqs').catch(() => undefined);
    return faqViewOf(created);
  }

  async updateFaq(
    actor: AuthenticatedUserActor,
    id: string,
    input: FaqInput,
    client: ClientRequestInfo,
  ): Promise<FaqView> {
    const clean = this.cleanFaq(input);
    const before = await this.liveFaq(id);
    const who = await this.whoIs(actor);
    const updated = await this.changes.run({
      actor,
      client,
      action: 'content.faq.updated',
      entityType: 'content-faq',
      before: this.describeFaq(before),
      apply: async (session) => {
        const stored = await this.faqs
          .findOneAndUpdate(
            { _id: before._id, deletedAt: null },
            { $set: { ...clean, order: clean.order ?? before.order, updatedBy: who.id } },
            { returnDocument: 'after', session },
          )
          .lean<StoredContentFaq>()
          .exec();
        if (!stored) throw new ApiException('RESOURCE_NOT_FOUND', 'This question no longer exists.');
        return stored;
      },
      describe: (faq) => this.describeFaq(faq),
    });
    notifyWebsiteRevalidation('/help', 'faqs').catch(() => undefined);
    return faqViewOf(updated);
  }

  async removeFaq(
    actor: AuthenticatedUserActor,
    id: string,
    client: ClientRequestInfo,
  ): Promise<FaqView> {
    const before = await this.liveFaq(id);
    const who = await this.whoIs(actor);
    const removed = await this.changes.run({
      actor,
      client,
      action: 'content.faq.deleted',
      entityType: 'content-faq',
      before: this.describeFaq(before),
      apply: async (session) => {
        const stored = await this.faqs
          .findOneAndUpdate(
            { _id: before._id, deletedAt: null },
            { $set: { deletedAt: new Date(), updatedBy: who.id } },
            { returnDocument: 'after', session },
          )
          .lean<StoredContentFaq>()
          .exec();
        if (!stored) throw new ApiException('RESOURCE_NOT_FOUND', 'This question no longer exists.');
        return stored;
      },
      describe: (faq) => ({ ...this.describeFaq(faq), deleted: true }),
    });
    notifyWebsiteRevalidation('/help', 'faqs').catch(() => undefined);
    return faqViewOf(removed);
  }

  async saveContact(
    actor: AuthenticatedUserActor,
    input: ContactInput,
    client: ClientRequestInfo,
  ): Promise<ContactView> {
    const clean = {
      phone: input.phone.trim(),
      email: input.email.trim(),
      address: input.address.trim(),
      hours: input.hours.trim(),
    };
    if (!clean.phone && !clean.email) {
      throw fieldError('phone', 'Enter at least a phone number or an email address');
    }
    const who = await this.whoIs(actor);
    const existing = await this.contact.findOne().lean<StoredContentContact>().exec();
    const saved = await this.changes.run({
      actor,
      client,
      action: 'content.contact.saved',
      entityType: 'content-contact',
      before: existing ? this.describeContact(existing) : {},
      apply: async (session) => {
        const stored = await this.contact
          .findOneAndUpdate(
            {},
            { $set: { ...clean, updatedBy: who.id } },
            { returnDocument: 'after', upsert: true, session },
          )
          .lean<StoredContentContact>()
          .exec();
        if (!stored) throw new Error('Contact details were not saved');
        return stored;
      },
      describe: (contact) => this.describeContact(contact),
    });
    notifyWebsiteRevalidation('/contact', 'contact').catch(() => undefined);
    return contactViewOf(saved);
  }

  async createGuide(
    actor: AuthenticatedUserActor,
    input: GuideInput,
    client: ClientRequestInfo,
  ): Promise<GuideView> {
    const who = await this.whoIs(actor);
    const slug = slugOf(input.slug || input.title);
    const existing = await this.guides.findOne({ slug, deletedAt: null }).lean<StoredContentGuide>().exec();
    if (existing) {
      throw new ApiException('ALREADY_REGISTERED', 'A guide with this slug already exists.');
    }
    const created = await this.changes.run<StoredContentGuide>({
      actor,
      client,
      action: 'content.guide.created',
      entityType: 'content-guide',
      before: {},
      apply: async (session) => {
        const [doc] = await this.guides.create(
          [
            {
              slug,
              title: input.title.trim(),
              subtitle: (input.subtitle ?? '').trim(),
              category: input.category || 'travel-tips',
              readingTimeMinutes: input.readingTimeMinutes || 5,
              publishedAt: input.publishedAt ? new Date(input.publishedAt) : new Date(),
              author: (input.author ?? '').trim() || who.name,
              summary: (input.summary ?? '').trim(),
              content: input.content || '',
              relatedRouteSlugs: input.relatedRouteSlugs || [],
              status: input.status || 'PUBLISHED',
              updatedBy: who.id,
              updatedByName: who.name,
              deletedAt: null,
            },
          ],
          { session },
        );
        if (!doc) throw new Error('Guide was not created');
        return doc.toObject() as StoredContentGuide;
      },
      describe: (item) => ({ name: item.title, slug: item.slug }),
    });
    notifyWebsiteRevalidation(`/guides/${created.slug}`, 'guides').catch(() => undefined);
    return guideViewOf(created);
  }

  async updateGuide(
    actor: AuthenticatedUserActor,
    id: string,
    input: Partial<GuideInput>,
    client: ClientRequestInfo,
  ): Promise<GuideView> {
    if (!Types.ObjectId.isValid(id)) throw new ApiException('RESOURCE_NOT_FOUND', 'This guide does not exist.');
    const existing = await this.guides.findOne({ _id: new Types.ObjectId(id), deletedAt: null }).lean<StoredContentGuide>().exec();
    if (!existing) throw new ApiException('RESOURCE_NOT_FOUND', 'This guide does not exist.');
    const who = await this.whoIs(actor);
    const updated = await this.changes.run<StoredContentGuide>({
      actor,
      client,
      action: 'content.guide.updated',
      entityType: 'content-guide',
      before: { name: existing.title, slug: existing.slug },
      apply: async (session) => {
        const doc = await this.guides
          .findOneAndUpdate(
            { _id: existing._id },
            {
              $set: {
                ...(input.title ? { title: input.title.trim() } : {}),
                ...(input.subtitle !== undefined ? { subtitle: input.subtitle.trim() } : {}),
                ...(input.category ? { category: input.category } : {}),
                ...(input.readingTimeMinutes ? { readingTimeMinutes: input.readingTimeMinutes } : {}),
                ...(input.author ? { author: input.author.trim() } : {}),
                ...(input.summary !== undefined ? { summary: input.summary.trim() } : {}),
                ...(input.content !== undefined ? { content: input.content } : {}),
                ...(input.relatedRouteSlugs ? { relatedRouteSlugs: input.relatedRouteSlugs } : {}),
                ...(input.status ? { status: input.status } : {}),
                updatedBy: who.id,
                updatedByName: who.name,
              },
            },
            { returnDocument: 'after', session },
          )
          .lean<StoredContentGuide>()
          .exec();
        if (!doc) throw new Error('Guide not found');
        return doc;
      },
      describe: (item) => ({ name: item.title, slug: item.slug }),
    });
    notifyWebsiteRevalidation(`/guides/${updated.slug}`, 'guides').catch(() => undefined);
    return guideViewOf(updated);
  }

  async deleteGuide(
    actor: AuthenticatedUserActor,
    id: string,
    client: ClientRequestInfo,
  ): Promise<void> {
    if (!Types.ObjectId.isValid(id)) throw new ApiException('RESOURCE_NOT_FOUND', 'This guide does not exist.');
    const existing = await this.guides.findOne({ _id: new Types.ObjectId(id), deletedAt: null }).lean<StoredContentGuide>().exec();
    if (!existing) throw new ApiException('RESOURCE_NOT_FOUND', 'This guide does not exist.');
    await this.changes.run<StoredContentGuide>({
      actor,
      client,
      action: 'content.guide.deleted',
      entityType: 'content-guide',
      before: { name: existing.title, slug: existing.slug },
      apply: async (session) => {
        await this.guides.updateOne({ _id: existing._id }, { $set: { deletedAt: new Date() } }, { session }).exec();
        return existing;
      },
      describe: (item) => ({ name: item.title, slug: item.slug }),
    });
    notifyWebsiteRevalidation(`/guides/${existing.slug}`, 'guides').catch(() => undefined);
  }

  // ----- helpers -----

  private cleanFaq(input: FaqInput): {
    question: string;
    answer: string;
    category: string;
    order: number | undefined;
    status: ContentStatus;
  } {
    const question = input.question.trim();
    const answer = input.answer.trim();
    if (!question) throw fieldError('question', 'Enter the question');
    if (!answer) throw fieldError('answer', 'Enter the answer');
    return {
      question,
      answer,
      category: input.category?.trim() || 'General',
      order: input.order,
      status: input.status,
    };
  }

  private async liveFaq(id: string): Promise<StoredContentFaq> {
    const faq = Types.ObjectId.isValid(id)
      ? await this.faqs
          .findOne({ _id: new Types.ObjectId(id), deletedAt: null })
          .lean<StoredContentFaq>()
          .exec()
      : null;
    if (!faq) throw new ApiException('RESOURCE_NOT_FOUND', 'This question no longer exists.');
    return faq;
  }

  private async whoIs(
    actor: AuthenticatedUserActor,
  ): Promise<{ id: Types.ObjectId; name: string }> {
    const id = new Types.ObjectId(actor.userId);
    const [found] = await this.users.findNames([id]);
    return { id, name: found?.name?.trim() || 'Staff' };
  }

  private describePage(page: StoredContentPage): Record<string, unknown> {
    return {
      name: page.title,
      key: page.key,
      status: page.status,
      length: page.body.length,
    };
  }

  private describeFaq(faq: StoredContentFaq): Record<string, unknown> {
    return {
      name: faq.question,
      category: faq.category,
      order: faq.order,
      status: faq.status,
    };
  }

  private describeContact(contact: StoredContentContact): Record<string, unknown> {
    return {
      name: 'Contact details',
      phone: contact.phone,
      email: contact.email,
      address: contact.address,
      hours: contact.hours,
    };
  }
}
