import { ApiException } from '../../common/errors/api-exception';
import {
  type WebhookDeliveryRow,
  type WebhookEvent,
  type WebhookSubscriptionRow,
} from './partner_webhooks_core.service';

export const WEBHOOK_TIMEOUT_MS = 10_000;

/* What partner webhooks show and how they are sent (partner_webhooks_core.service.ts holds the logic). */

export interface WebhookSubscriptionView {
  id: string;
  partnerId: string;
  url: string;
  secretHint: string;
  events: WebhookEvent[];
  status: string;
  createdAt: string;
}

export interface WebhookDeliveryView {
  id: string;
  subscriptionId: string;
  partnerId: string;
  eventId: string;
  eventType: string;
  attempts: number;
  status: string;
  responseStatus: number | null;
  lastError: string;
  nextAttemptAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

/** What a sender does: POST the body with the headers; the HTTP status, or an error. */
export type WebhookTransport = (
  url: string,
  headers: Record<string, string>,
  body: string,
) => Promise<{ status: number }>;

export const fetchTransport: WebhookTransport = async (url, headers, body) => {
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
  });
  return { status: response.status };
};

/** https only in production, and never to an address inside a private network (SSRF). */
export function checkWebhookUrl(raw: string, production: boolean): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ApiException(
      'VALIDATION_FAILED',
      'Enter a full web address, starting with https://.',
    );
  }
  const host = url.hostname.toLowerCase();
  const local =
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === '[::1]' ||
    host.startsWith('[fc') ||
    host.startsWith('[fd');
  if (production && (url.protocol !== 'https:' || local)) {
    throw new ApiException(
      'VALIDATION_FAILED',
      'The webhook address must be a public https:// address.',
    );
  }
  if (!['https:', 'http:'].includes(url.protocol)) {
    throw new ApiException('VALIDATION_FAILED', 'The webhook address must start with https://.');
  }
  if (url.username || url.password) {
    throw new ApiException(
      'VALIDATION_FAILED',
      'The webhook address cannot contain a user name or password.',
    );
  }
  return url.toString();
}

export function viewOfSubscription(row: WebhookSubscriptionRow): WebhookSubscriptionView {
  return {
    id: row._id.toHexString(),
    partnerId: row.partnerId.toHexString(),
    url: row.url,
    secretHint: row.secretHint,
    events: row.events,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

export function viewOfDelivery(row: WebhookDeliveryRow): WebhookDeliveryView {
  return {
    id: row._id.toHexString(),
    subscriptionId: row.subscriptionId.toHexString(),
    partnerId: row.partnerId.toHexString(),
    eventId: row.eventId,
    eventType: row.eventType,
    attempts: row.attempts,
    status: row.status,
    responseStatus: row.responseStatus ?? null,
    lastError: row.lastError ?? '',
    nextAttemptAt: row.nextAttemptAt ? row.nextAttemptAt.toISOString() : null,
    deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}
