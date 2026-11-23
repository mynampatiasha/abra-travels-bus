import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Types } from 'mongoose';
import { ApiException } from '../../common/errors/api-exception';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { UsersService } from '../users/services/users.service';
import {
  ACCESS_LEVEL_LABELS,
  type AccessLevel,
  findPage,
  keysForPageLevel,
  managedKeys,
  pagesFor,
  permissionKeysFromLevels,
} from './permissions/access-pages';
import { ALL_PERMISSIONS_WILDCARD, PermissionRegistry } from './permissions/permission-registry';
import { RoleRepository, type StoredRole } from './repositories/role.repository';
import { findSystemRole } from './roles/system-roles';
import { AuditedChangeRunner } from './services/audited-change.service';
import { invalidInput } from './services/authorization-rules';
import { EffectivePermissionsService } from './services/effective-permissions.service';

/*
 * Own staff roles per operator (owner decision of 22 Nov 2026: "Yes, own roles per operator").
 * An operator administrator creates, renames, changes and deletes custom roles for its own
 * company in the client portal (Staff > Roles). Rules (documentation/authorization.md §3a):
 *  - a custom role has operatorId = the operator; it is visible and assignable only inside it;
 *  - it may only hold permissions that OPERATOR_STAFF accounts may hold AND that the operator
 *    administrator role holds AND that the person editing holds; never the wildcard;
 *  - the system roles stay read-only here;
 *  - deleting a role somebody holds is refused (RESOURCE_IN_USE) unless the holders are moved to
 *    another role the portal may give;
 *  - every change is audited (operator-role.*) and bumps permissionVersion of the holders.
 */

/** The system roles the portal shows beside the custom ones; read-only here. */
export const PORTAL_SYSTEM_ROLE_KEYS = [
  'OPERATOR_ADMIN',
  'OPERATOR_MANAGER',
  'BOOKING_STAFF',
  'ACCOUNT_STAFF',
] as const;

/** Roles the portal may never give to a person, whatever else is true. */
const NEVER_PORTAL_GRANTABLE = ['SUPER_ADMIN', 'OPERATOR_ADMIN', 'DRIVER', 'CONDUCTOR'];

/** A company keeps its list readable. */
const MAX_CUSTOM_ROLES = 30;

/**
 * May the portal of this operator give this role to one of its people? An operator role (account
 * kind OPERATOR_STAFF) that is not the owner role, a driver or conductor role, never the
 * wildcard, and, when it is a custom role of a company, only that company's own.
 */
export function isPortalGrantable(role: StoredRole, operatorId: Types.ObjectId | string): boolean {
  if (role.userType !== 'OPERATOR_STAFF') return false;
  if (NEVER_PORTAL_GRANTABLE.includes(role.key)) return false;
  if (role.permissionKeys.includes(ALL_PERMISSIONS_WILDCARD)) return false;
  if (role.operatorId && !role.operatorId.equals(new Types.ObjectId(operatorId))) return false;
  return true;
}

export interface OperatorRoleView {
  key: string;
  name: string;
  description: string;
  isSystemRole: boolean;
  /** Custom roles of this operator; the system roles are read-only here. */
  editable: boolean;
  levels: Record<string, AccessLevel>;
  /** Pages whose permission keys do not match one level exactly. */
  inexactPages: string[];
  /** Permission keys outside the matrix pages (for example operator-bookings.cancel). */
  extraPermissionKeys: string[];
  permissionKeys: string[];
  /** People of this operator who hold the role (custom roles only; null for system roles). */
  holders: number | null;
}

export interface OperatorRolesView {
  levels: ReadonlyArray<{ level: AccessLevel; label: string }>;
  pages: ReadonlyArray<{ id: string; title: string }>;
  roles: OperatorRoleView[];
  /** Every key a custom role of this operator may hold (the ceiling). */
  grantableKeys: string[];
  /** The ceiling keys no page owns, with their names, for the "More permissions" list. */
  extraKeys: Array<{ key: string; name: string; description: string }>;
}

function notFound(): ApiException {
  return new ApiException('RESOURCE_NOT_FOUND', 'That role was not found');
}

function customKey(name: string): string {
  const slug = name
    .toUpperCase()
    .replace(/[^A-Z]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 30);
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const suffix = [...randomBytes(6)].map((byte) => letters[byte % letters.length]).join('');
  return `OP_${slug || 'ROLE'}_${suffix}`;
}

@Injectable()
export class OperatorRolesClientManageService {
  constructor(
    private readonly roles: RoleRepository,
    private readonly users: UsersService,
    private readonly changes: AuditedChangeRunner,
    private readonly effectivePermissions: EffectivePermissionsService,
  ) {}

  private operatorOf(actor: AuthenticatedUserActor): Types.ObjectId {
    if (actor.userType !== 'OPERATOR_STAFF' || !actor.operatorId) {
      throw new ApiException('PERMISSION_DENIED', 'Only operator staff manage operator roles here.');
    }
    return new Types.ObjectId(actor.operatorId);
  }

  /**
   * The keys a custom role of this operator may hold: grantable to OPERATOR_STAFF, held by the
   * operator administrator role (as stored, so an access-matrix change by the Super Admin counts),
   * and held by the person editing. Never the wildcard.
   */
  async ceiling(actor: AuthenticatedUserActor): Promise<Set<string>> {
    const stored = await this.roles.findByKey('OPERATOR_ADMIN');
    const adminKeys = new Set<string>(
      stored?.permissionKeys ?? findSystemRole('OPERATOR_ADMIN')?.permissionKeys ?? [],
    );
    const mine = await this.effectivePermissions.forActor(actor);
    return new Set(
      PermissionRegistry.keys().filter(
        (key) =>
          PermissionRegistry.isGrantableTo(key, 'OPERATOR_STAFF') &&
          adminKeys.has(key) &&
          (mine.hasWildcard || mine.permissions.has(key)),
      ),
    );
  }

  private async ownCustomRoles(operatorId: Types.ObjectId): Promise<StoredRole[]> {
    return (await this.roles.findAll()).filter(
      (role) => !role.isSystemRole && role.operatorId?.equals(operatorId),
    );
  }

  private async ownRole(actor: AuthenticatedUserActor, roleKey: string): Promise<StoredRole> {
    const operatorId = this.operatorOf(actor);
    const role = await this.roles.findByKey(roleKey);
    // Another operator's role is "not found"; a system role cannot be changed here
    if (!role) throw notFound();
    if (role.isSystemRole || !role.operatorId) {
      if (PORTAL_SYSTEM_ROLE_KEYS.includes(role.key as never)) {
        throw new ApiException('PERMISSION_DENIED', 'A system role cannot be changed here.');
      }
      throw notFound();
    }
    if (!role.operatorId.equals(operatorId)) throw notFound();
    return role;
  }

  /**
   * What a company role can ever hold, whoever edits it: keys grantable to OPERATOR_STAFF that the
   * stored OPERATOR_ADMIN role holds. Levels are read against these keys only, so a page whose
   * "View" also covers a platform-only key (bookings.export) still reads as View, not None.
   */
  private async roleCeiling(): Promise<Set<string>> {
    const stored = await this.roles.findByKey('OPERATOR_ADMIN');
    const adminKeys = new Set<string>(
      stored?.permissionKeys ?? findSystemRole('OPERATOR_ADMIN')?.permissionKeys ?? [],
    );
    return new Set(
      PermissionRegistry.keys().filter(
        (key) => PermissionRegistry.isGrantableTo(key, 'OPERATOR_STAFF') && adminKeys.has(key),
      ),
    );
  }

  /** The level of every page, read from the keys, counting only the keys a company role may hold. */
  private levelsOf(keys: readonly string[], allowed: ReadonlySet<string>) {
    const set = new Set(keys);
    const levels: Record<string, AccessLevel> = {};
    const inexact: string[] = [];
    for (const page of pagesFor('OPERATOR')) {
      const levelKeys = (level: AccessLevel) =>
        keysForPageLevel(page, level).filter((key) => allowed.has(key));
      const owned = levelKeys('FULL');
      const held = owned.filter((key) => set.has(key));
      let level: AccessLevel = 'NONE';
      let exact = held.length === 0;
      if (held.length > 0) {
        for (const candidate of ['FULL', 'EDIT', 'VIEW'] as const) {
          const wanted = levelKeys(candidate);
          if (wanted.length > 0 && wanted.every((key) => set.has(key))) {
            level = candidate;
            exact = wanted.length === held.length;
            break;
          }
        }
      }
      levels[page.id] = level;
      if (!exact) inexact.push(page.id);
    }
    return { levels, inexact };
  }

  private view(
    role: StoredRole,
    holders: number | null,
    allowed: ReadonlySet<string>,
  ): OperatorRoleView {
    const owned = managedKeys('OPERATOR');
    const keys = role.permissionKeys.filter((key) => key !== ALL_PERMISSIONS_WILDCARD);
    const { levels, inexact } = this.levelsOf(keys, allowed);
    return {
      key: role.key,
      name: role.name,
      description: role.description,
      isSystemRole: role.isSystemRole,
      editable: !role.isSystemRole && !!role.operatorId,
      levels,
      inexactPages: inexact,
      extraPermissionKeys: keys.filter((key) => !owned.has(key)).sort(),
      permissionKeys: [...keys].sort(),
      holders,
    };
  }

  /**
   * The final keys of a custom role: the page levels turned into keys plus the extra keys, kept
   * inside the ceiling. An extra key outside the ceiling (or the wildcard) is refused outright,
   * so an attempt to grant more than one holds is a 403, never a silent success.
   */
  private keysFor(
    ceiling: ReadonlySet<string>,
    levels: Readonly<Record<string, AccessLevel>>,
    extraKeys: readonly string[],
  ): string[] {
    const refused = extraKeys.filter(
      (key) => key === ALL_PERMISSIONS_WILDCARD || !PermissionRegistry.has(key) || !ceiling.has(key),
    );
    if (refused.length > 0) {
      throw new ApiException(
        'PERMISSION_DENIED',
        `A role of your company cannot hold ${refused.join(', ')}.`,
        { keys: refused },
      );
    }
    for (const pageId of Object.keys(levels)) {
      if (!findPage('OPERATOR', pageId)) throw invalidInput('levels', `unknown page ${pageId}`);
    }
    return permissionKeysFromLevels('OPERATOR', levels, extraKeys).filter((key) => ceiling.has(key));
  }

  private async holdersOf(role: StoredRole): Promise<number> {
    return this.users.countWithRole(role._id);
  }

  async list(actor: AuthenticatedUserActor): Promise<OperatorRolesView> {
    const operatorId = this.operatorOf(actor);
    const ceiling = await this.ceiling(actor);
    const allowed = await this.roleCeiling();
    const system = await this.roles.findByKeys([...PORTAL_SYSTEM_ROLE_KEYS]);
    const ordered = PORTAL_SYSTEM_ROLE_KEYS.map((key) => system.find((role) => role.key === key)).filter(
      (role): role is StoredRole => !!role,
    );
    const custom = (await this.ownCustomRoles(operatorId)).sort((a, b) => a.name.localeCompare(b.name));
    const owned = managedKeys('OPERATOR');
    return {
      levels: (Object.keys(ACCESS_LEVEL_LABELS) as AccessLevel[]).map((level) => ({
        level,
        label: ACCESS_LEVEL_LABELS[level],
      })),
      pages: pagesFor('OPERATOR').map((page) => ({ id: page.id, title: page.title })),
      roles: [
        ...ordered.map((role) => this.view(role, null, allowed)),
        ...(await Promise.all(custom.map(async (role) => this.view(role, await this.holdersOf(role), allowed)))),
      ],
      grantableKeys: [...ceiling].sort(),
      extraKeys: [...ceiling]
        .filter((key) => !owned.has(key))
        .sort()
        .map((key) => {
          const definition = PermissionRegistry.get(key);
          return { key, name: definition?.name ?? key, description: definition?.description ?? '' };
        }),
    };
  }

  async create(
    actor: AuthenticatedUserActor,
    input: {
      name: string;
      copyFromRoleKey?: string | undefined;
      levels?: Record<string, AccessLevel> | undefined;
      extraPermissionKeys?: string[] | undefined;
    },
    client: ClientRequestInfo,
  ): Promise<OperatorRoleView> {
    const operatorId = this.operatorOf(actor);
    const name = input.name.trim();
    const own = await this.ownCustomRoles(operatorId);
    if (own.length >= MAX_CUSTOM_ROLES) {
      throw invalidInput('name', `A company can have at most ${MAX_CUSTOM_ROLES} roles of its own`);
    }
    await this.assertNameFree(own, name);
    const ceiling = await this.ceiling(actor);
    const allowed = await this.roleCeiling();
    let base: StoredRole | undefined;
    if (input.copyFromRoleKey) {
      const found = await this.roles.findByKey(input.copyFromRoleKey);
      const usable =
        found &&
        found.userType === 'OPERATOR_STAFF' &&
        (PORTAL_SYSTEM_ROLE_KEYS.includes(found.key as never) || found.operatorId?.equals(operatorId));
      if (!usable) throw invalidInput('copyFromRoleKey', 'Choose another role');
      base = found;
    }
    const owned = managedKeys('OPERATOR');
    const baseKeys = (base?.permissionKeys ?? []).filter((key) => ceiling.has(key));
    const levels =
      input.levels ?? (base ? this.levelsOf(baseKeys, allowed).levels : this.levelsOf([], allowed).levels);
    const extras = input.extraPermissionKeys ?? baseKeys.filter((key) => !owned.has(key));
    const permissionKeys = this.keysFor(ceiling, levels, extras);

    const created = await this.changes.run<StoredRole>({
      actor,
      client,
      action: 'operator-role.created',
      entityType: 'role',
      before: {},
      apply: (session) =>
        this.roles.createCustomRole(
          {
            key: customKey(name),
            name,
            description: base ? `Copy of ${base.name}` : 'Custom role',
            userType: 'OPERATOR_STAFF',
            dataScopeType: 'OWN_OPERATOR',
            permissionKeys,
            pageLevels: this.levelsOf(permissionKeys, allowed).levels,
            operatorId,
          },
          session,
        ),
      describe: (role) => ({
        key: role.key,
        name: role.name,
        copiedFrom: base?.key ?? null,
        permissionKeys: role.permissionKeys,
      }),
      operatorIdOf: (role) => role.operatorId,
    });
    return this.view(created, 0, allowed);
  }

  async rename(
    actor: AuthenticatedUserActor,
    roleKey: string,
    name: string,
    client: ClientRequestInfo,
  ): Promise<OperatorRoleView> {
    const role = await this.ownRole(actor, roleKey);
    const allowed = await this.roleCeiling();
    const trimmed = name.trim();
    await this.assertNameFree(
      (await this.ownCustomRoles(role.operatorId!)).filter((r) => r.key !== role.key),
      trimmed,
    );
    const updated = await this.changes.run<StoredRole>({
      actor,
      client,
      action: 'operator-role.renamed',
      entityType: 'role',
      before: { key: role.key, name: role.name },
      apply: async (session) => {
        await this.roles.rename(role.key, { name: trimmed, description: role.description }, session);
        return { ...role, name: trimmed };
      },
      describe: (r) => ({ key: r.key, name: r.name }),
      operatorIdOf: (r) => r.operatorId,
    });
    return this.view(updated, await this.holdersOf(updated), allowed);
  }

  /** Changes what the role may do: page levels and/or the extra keys. */
  async setAccess(
    actor: AuthenticatedUserActor,
    roleKey: string,
    input: {
      levels?: Record<string, AccessLevel> | undefined;
      extraPermissionKeys?: string[] | undefined;
      reason?: string | undefined;
    },
    client: ClientRequestInfo,
  ): Promise<OperatorRoleView> {
    const role = await this.ownRole(actor, roleKey);
    const ceiling = await this.ceiling(actor);
    const allowed = await this.roleCeiling();
    const current = this.view(role, null, allowed);
    const levels = { ...current.levels, ...(input.levels ?? {}) };
    const extras = input.extraPermissionKeys ?? current.extraPermissionKeys.filter((key) => ceiling.has(key));
    const permissionKeys = this.keysFor(ceiling, levels, extras);
    const updated = await this.changes.run<StoredRole>({
      actor,
      client,
      action: 'operator-role.changed',
      entityType: 'role',
      before: { key: role.key, permissionKeys: [...role.permissionKeys].sort() },
      ...(input.reason ? { reason: input.reason } : {}),
      apply: async (session) => {
        await this.roles.setAccess(
          role.key,
          { pageLevels: this.levelsOf(permissionKeys, allowed).levels, permissionKeys },
          session,
        );
        // The holders' next token carries the new access
        await this.users.bumpPermissionVersionForRoles([role._id], session);
        return { ...role, permissionKeys };
      },
      describe: (r) => ({ key: r.key, permissionKeys: r.permissionKeys }),
      operatorIdOf: (r) => r.operatorId,
    });
    return this.view(updated, await this.holdersOf(updated), allowed);
  }

  /** Deleting a role somebody holds is refused unless they are moved to another role first. */
  async remove(
    actor: AuthenticatedUserActor,
    roleKey: string,
    input: { reason?: string | undefined; reassignToRoleKey?: string | undefined },
    client: ClientRequestInfo,
  ): Promise<{ deleted: true; reassigned: number }> {
    const role = await this.ownRole(actor, roleKey);
    let target: StoredRole | null = null;
    if (input.reassignToRoleKey) {
      target = await this.roles.findByKey(input.reassignToRoleKey);
      if (!target || target.key === role.key || !isPortalGrantable(target, role.operatorId!)) {
        throw invalidInput('reassignToRoleKey', 'Choose another role of your company');
      }
    }
    let reassigned = 0;
    await this.changes.run<StoredRole>({
      actor,
      client,
      action: 'operator-role.deleted',
      entityType: 'role',
      before: { key: role.key, name: role.name, permissionKeys: [...role.permissionKeys].sort() },
      ...(input.reason ? { reason: input.reason } : {}),
      apply: async (session) => {
        const holders = await this.users.countWithRole(role._id, session);
        if (holders > 0 && !target) {
          throw new ApiException(
            'RESOURCE_IN_USE',
            `${holders} person(s) still have this role. Give them another role first.`,
            { holders },
          );
        }
        if (target && holders > 0) {
          reassigned = await this.users.replaceRoleForHolders(role._id, target._id, session);
        }
        await this.roles.deleteCustomRole(role.key, session);
        return role;
      },
      describe: () => ({ deleted: true, reassignedTo: target?.key ?? null, reassigned }),
      operatorIdOf: (r) => r.operatorId,
    });
    return { deleted: true, reassigned };
  }

  private async assertNameFree(own: readonly StoredRole[], name: string): Promise<void> {
    const lower = name.toLowerCase();
    const system = await this.roles.findByKeys([...PORTAL_SYSTEM_ROLE_KEYS]);
    if ([...own, ...system].some((role) => role.name.toLowerCase() === lower)) {
      throw invalidInput('name', 'A role with this name already exists');
    }
  }
}
