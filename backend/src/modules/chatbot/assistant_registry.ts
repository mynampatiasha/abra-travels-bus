import { Injectable, Module } from '@nestjs/common';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import {
  type AuthenticatedUserActor,
  type UserType,
} from '../../common/request-context/request-actor';

/*
 * The assistant's tool registry, on its own so that every module that owns data can register
 * its tools without importing the chat service (and without import cycles): a module imports
 * `AssistantRegistryModule`, injects `AssistantToolRegistry` and calls `register` when it starts.
 *
 * Rules every tool follows:
 * - READ tools call the module's own service, the one the REST endpoint calls, so the data
 *   scope (own records, own operator, assigned trips) is exactly the REST one.
 * - ACTION tools only propose: `run` returns a description and the parameters to keep; nothing
 *   changes until the person confirms on screen, and `execute` then calls the same service as
 *   the normal button (which writes its own audit entry).
 * - Results never carry another person's contact details; names of other people are shortened.
 */

export type AssistantAudience = 'ADMIN' | 'OPERATOR' | 'CUSTOMER' | 'DRIVER';
export const ALL_AUDIENCES: readonly AssistantAudience[] = [
  'ADMIN',
  'OPERATOR',
  'CUSTOMER',
  'DRIVER',
];

export function audienceOf(userType: UserType): AssistantAudience | undefined {
  switch (userType) {
    case 'STAFF':
      return 'ADMIN';
    case 'OPERATOR_STAFF':
      return 'OPERATOR';
    case 'CUSTOMER':
      return 'CUSTOMER';
    case 'DRIVER':
      return 'DRIVER';
    default:
      return undefined;
  }
}

export interface ToolContext {
  actor: AuthenticatedUserActor;
  permissions: ReadonlySet<string>;
  roleKeys: readonly string[];
  hasWildcard: boolean;
  /** The language the answer is in (one of the 8 of Appendix K). */
  language?: string;
  /** Network facts of the request, for the audit entry of a confirmed change. */
  client?: ClientRequestInfo;
}

export interface AssistantTool {
  name: string;
  /** What the model reads to decide when to use it. */
  description: string;
  /** JSON schema of the arguments (an object). */
  parameters: Record<string, unknown>;
  audiences: readonly AssistantAudience[];
  /** Permission the person must hold; omit for "their own data". */
  permission?: string;
  /**
   * READ looks something up for the person. ACTION only proposes a change: `run` returns a
   * description and the parameters to keep, and `execute` makes the change after the person
   * confirms (the permission is checked again then).
   */
  kind: 'READ' | 'ACTION';
  run(context: ToolContext, args: Record<string, unknown>): Promise<unknown>;
  execute?(context: ToolContext, params: Record<string, unknown>): Promise<string>;
}

/** Features add their own tools here (bookings for customers, trips for operators, ...). */
@Injectable()
export class AssistantToolRegistry {
  private readonly tools = new Map<string, AssistantTool>();

  register(tool: AssistantTool): void {
    if (this.tools.has(tool.name))
      throw new Error(`Assistant tool "${tool.name}" is registered twice`);
    this.tools.set(tool.name, tool);
  }

  get(name: string): AssistantTool | undefined {
    return this.tools.get(name);
  }

  names(): string[] {
    return [...this.tools.keys()];
  }

  /** The tools this person may use right now. */
  allowedFor(
    audience: AssistantAudience,
    context: ToolContext,
    allowActions: boolean,
  ): AssistantTool[] {
    return [...this.tools.values()].filter(
      (tool) =>
        tool.audiences.includes(audience) &&
        (tool.kind === 'READ' || allowActions) &&
        (!tool.permission || context.hasWildcard || context.permissions.has(tool.permission)),
    );
  }
}

/** One registry for the whole application; every module that registers tools imports this. */
@Module({ providers: [AssistantToolRegistry], exports: [AssistantToolRegistry] })
export class AssistantRegistryModule {}

// ===== Helpers shared by the tools of every module ===================================

export const NO_ARGUMENTS = { type: 'object', properties: {}, additionalProperties: false };

/** "₹1,250" or "₹1,250.50": amounts the model can repeat without doing maths. */
export function rupees(paise: number | null | undefined): string {
  const value = (paise ?? 0) / 100;
  return `₹${
    Number.isInteger(value)
      ? value.toLocaleString('en-IN')
      : value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  }`;
}

const IST_OFFSET_MS = 330 * 60_000;

/** YYYY-MM-DD of an instant in India time. */
export function indiaDate(at: Date = new Date()): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The India day that contains `at`, as a half-open UTC range. */
export function indiaDayRange(at: Date = new Date()): { from: Date; to: Date; day: string } {
  const day = indiaDate(at);
  const from = new Date(`${day}T00:00:00.000+05:30`);
  return { from, to: new Date(from.getTime() + 86_400_000), day };
}

/** "Sat 22 Nov, 21:30" in India time, the way people read a departure. */
export function indiaDateTime(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const at = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(at.getTime())) return null;
  return at.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/** "Priya N." for "Priya Nair": enough to call someone at the door, not a full identity. */
export function shortName(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '';
  const first = parts[0]!;
  const last = parts.length > 1 ? parts[parts.length - 1]! : '';
  return last ? `${first} ${last[0]!.toUpperCase()}.` : first;
}

/** A text argument the model sent, trimmed and capped; undefined when it is missing or empty. */
export function textArg(
  args: Record<string, unknown>,
  name: string,
  max = 200,
): string | undefined {
  const value = args[name];
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const text = String(value).trim().slice(0, max);
  return text.length > 0 ? text : undefined;
}

/** A whole-number argument within bounds; undefined when it is missing or not a number. */
export function intArg(
  args: Record<string, unknown>,
  name: string,
  min: number,
  max: number,
): number | undefined {
  const raw = args[name];
  const value = typeof raw === 'string' ? Number(raw.trim()) : raw;
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const whole = Math.round(value);
  return whole < min || whole > max ? undefined : whole;
}

/** PNRs look like ABR and 7 letters or digits. */
export const PNR_PATTERN = /^ABR[A-Z0-9]{7}$/;

export function pnrArg(args: Record<string, unknown>, name = 'pnr'): string | undefined {
  const text = textArg(args, name, 20)?.toUpperCase().replace(/\s+/g, '');
  return text && PNR_PATTERN.test(text) ? text : undefined;
}

/** A sentence the model reads when a tool cannot answer; never a stack trace or a host name. */
export function toolMessage(message: string): { message: string } {
  return { message };
}
