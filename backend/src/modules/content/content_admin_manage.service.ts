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

export const PAGE_KEYS = ['terms', 'privacy', 'about', 'refund', 'grievance'] as const;
export type PageKey = (typeof PAGE_KEYS)[number];
export const CONTENT_STATUSES = ['DRAFT', 'PUBLISHED'] as const;
export type ContentStatus = (typeof CONTENT_STATUSES)[number];

export const GUIDE_CATEGORIES = [
  'pilgrimage',
  'commute',
  'weekend-getaway',
  'travel-tips',
] as const;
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
  whatsapp?: string;
  emergency?: string;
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
    whatsapp: { type: String, default: '', maxlength: 40 },
    emergency: { type: String, default: '', maxlength: 40 },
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
  whatsapp?: string | undefined;
  emergency?: string | undefined;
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
  refund: 'Cancellation and refund policy',
  grievance: 'Grievance redressal',
};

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
    phone: contact?.phone ?? '',
    whatsapp: contact?.whatsapp ?? '',
    email: contact?.email ?? '',
    address: contact?.address ?? '',
    hours: contact?.hours ?? '',
    emergency: contact?.emergency ?? '',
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
  const url = process.env.PUBLIC_WEBSITE_URL;
  const secret = process.env.REVALIDATE_SECRET;
  // Both must be set (no built-in default): otherwise the website refreshes on its own timer
  if (!url || !secret) return;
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
    throw new ApiException('RESOURCE_NOT_FOUND', 'This guide does not exist.');
  }

  // ----- admin reading -----

  /** All three pages, written or not: a page nobody wrote yet shows as an empty draft. */
  async listPages(): Promise<PageView[]> {
    const stored = await this.pages.find().lean<StoredContentPage[]>().exec();
    return PAGE_KEYS.map((key) => {
      const page = stored.find((item) => item.key === key);
      return page
        ? pageViewOf(page)
        : {
            key,
            title: DEFAULT_TITLES[key],
            body: '',
            status: 'DRAFT',
            updatedBy: '',
            updatedAt: null,
          };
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
      ? await this.guides
          .findOne({ _id: new Types.ObjectId(id), deletedAt: null })
          .lean<StoredContentGuide>()
          .exec()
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
      ((
        await this.faqs
          .findOne({ deletedAt: null })
          .sort({ order: -1 })
          .lean<StoredContentFaq>()
          .exec()
      )?.order ?? 0) + 1;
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
        return faq.toObject();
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
        if (!stored)
          throw new ApiException('RESOURCE_NOT_FOUND', 'This question no longer exists.');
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
        if (!stored)
          throw new ApiException('RESOURCE_NOT_FOUND', 'This question no longer exists.');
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
      whatsapp: (input.whatsapp ?? '').trim(),
      emergency: (input.emergency ?? '').trim(),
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
    const existing = await this.guides
      .findOne({ slug, deletedAt: null })
      .lean<StoredContentGuide>()
      .exec();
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
        return doc.toObject();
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
    if (!Types.ObjectId.isValid(id))
      throw new ApiException('RESOURCE_NOT_FOUND', 'This guide does not exist.');
    const existing = await this.guides
      .findOne({ _id: new Types.ObjectId(id), deletedAt: null })
      .lean<StoredContentGuide>()
      .exec();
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
                ...(input.readingTimeMinutes
                  ? { readingTimeMinutes: input.readingTimeMinutes }
                  : {}),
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
    if (!Types.ObjectId.isValid(id))
      throw new ApiException('RESOURCE_NOT_FOUND', 'This guide does not exist.');
    const existing = await this.guides
      .findOne({ _id: new Types.ObjectId(id), deletedAt: null })
      .lean<StoredContentGuide>()
      .exec();
    if (!existing) throw new ApiException('RESOURCE_NOT_FOUND', 'This guide does not exist.');
    await this.changes.run<StoredContentGuide>({
      actor,
      client,
      action: 'content.guide.deleted',
      entityType: 'content-guide',
      before: { name: existing.title, slug: existing.slug },
      apply: async (session) => {
        await this.guides
          .updateOne({ _id: existing._id }, { $set: { deletedAt: new Date() } }, { session })
          .exec();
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
