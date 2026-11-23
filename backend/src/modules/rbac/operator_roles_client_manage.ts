import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { type Request } from 'express';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from './decorators/require-permission.decorator';
import {
  OperatorRolesClientManageService,
  type OperatorRoleView,
  type OperatorRolesView,
} from './operator_roles_client_manage.service';
import { ACCESS_LEVELS } from './permissions/access-pages';

// ===== 1. REQUESTS =====

const roleKey = z.string().regex(/^[A-Z][A-Z_]{1,63}$/, 'must be a role key');
const level = z.enum(ACCESS_LEVELS);
const levels = z.record(z.string().regex(/^[a-z]{2,24}$/, 'must be a page id'), level);
const extraKeys = z.array(z.string().trim().min(1).max(80)).max(120);
const reason = z.string().trim().min(3).max(300);

class RoleKeyParam extends createZodDto(z.object({ roleKey })) {}
class RolePageParam extends createZodDto(
  z.object({ roleKey, pageId: z.string().regex(/^[a-z]{2,24}$/, 'must be a page id') }),
) {}
class CreateOperatorRoleDto extends createZodDto(
  z.object({
    name: z.string().trim().min(2).max(80),
    /** Start from a role of this portal (a system role or one of the company's own). */
    copyFromRoleKey: roleKey.optional(),
    levels: levels.optional(),
    extraPermissionKeys: extraKeys.optional(),
  }),
) {}
class RenameOperatorRoleDto extends createZodDto(z.object({ name: z.string().trim().min(2).max(80) })) {}
class SetOperatorRoleAccessDto extends createZodDto(
  z.object({ levels: levels.optional(), extraPermissionKeys: extraKeys.optional(), reason: reason.optional() }),
) {}
class SetOperatorRolePageDto extends createZodDto(z.object({ level, reason: reason.optional() })) {}
class DeleteOperatorRoleDto extends createZodDto(
  z.object({ reason: reason.optional(), reassignToRoleKey: roleKey.optional() }),
) {}

// ===== 2. CONTROLLER =====

const RULES =
  'Operator account only; only the caller operator\'s own custom roles can be changed (another ' +
  "operator's role answers 404, the system roles 403). A role may only hold permissions that " +
  'operator staff may hold, that the operator administrator role holds and that the caller holds; ' +
  'never the wildcard. Audited; holders get the new access on their next token refresh.';

/** Staff > Roles in the client portal: the company's own staff roles. */
@ApiTags('authorization')
@Controller('client/roles')
export class OperatorRolesClientManageController {
  constructor(private readonly roles: OperatorRolesClientManageService) {}

  // permission: roles.read | audit: none | notifies: nobody
  @Get()
  @RequirePermission('roles.read')
  @ApiOperation({
    summary: 'The roles of my company',
    description:
      'Requires roles.read and an operator account. The system roles (read-only) and the company\'s own ' +
      'roles with their level on every portal page, the keys a role may hold and the holders.',
  })
  @ApiResponse({ status: 200, description: 'Levels, pages, roles and the permission ceiling' })
  list(@CurrentActor() actor: AuthenticatedUserActor): Promise<OperatorRolesView> {
    return this.roles.list(actor);
  }

  // permission: roles.manage | audit: operator-role.created
  @Post()
  @RequirePermission('roles.manage')
  @ZodApiBody(CreateOperatorRoleDto)
  @ApiOperation({ summary: 'Add a role of my company', description: `Requires roles.manage. ${RULES}` })
  create(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: CreateOperatorRoleDto,
    @Req() request: Request,
  ): Promise<OperatorRoleView> {
    return this.roles.create(actor, body, clientRequestInfo(request));
  }

  // permission: roles.manage | audit: operator-role.renamed
  @Patch(':roleKey')
  @RequirePermission('roles.manage')
  @ZodApiBody(RenameOperatorRoleDto)
  @ApiOperation({ summary: 'Rename a role of my company', description: `Requires roles.manage. ${RULES}` })
  rename(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: RoleKeyParam,
    @Body() body: RenameOperatorRoleDto,
    @Req() request: Request,
  ): Promise<OperatorRoleView> {
    return this.roles.rename(actor, params.roleKey, body.name, clientRequestInfo(request));
  }

  // permission: roles.manage | audit: operator-role.changed | bumps permissionVersion of holders
  @Put(':roleKey')
  @RequirePermission('roles.manage')
  @ZodApiBody(SetOperatorRoleAccessDto)
  @ApiOperation({
    summary: 'Change what a role of my company may do',
    description: `Requires roles.manage. Page levels and/or the extra permission keys. ${RULES}`,
  })
  setAccess(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: RoleKeyParam,
    @Body() body: SetOperatorRoleAccessDto,
    @Req() request: Request,
  ): Promise<OperatorRoleView> {
    return this.roles.setAccess(actor, params.roleKey, body, clientRequestInfo(request));
  }

  // permission: roles.manage | audit: operator-role.changed | bumps permissionVersion of holders
  @Put(':roleKey/pages/:pageId')
  @RequirePermission('roles.manage')
  @ZodApiBody(SetOperatorRolePageDto)
  @ApiOperation({ summary: 'Set one page of a role of my company', description: `Requires roles.manage. ${RULES}` })
  setPage(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: RolePageParam,
    @Body() body: SetOperatorRolePageDto,
    @Req() request: Request,
  ): Promise<OperatorRoleView> {
    return this.roles.setAccess(
      actor,
      params.roleKey,
      { levels: { [params.pageId]: body.level }, reason: body.reason },
      clientRequestInfo(request),
    );
  }

  // permission: roles.manage | audit: operator-role.deleted
  @Delete(':roleKey')
  @RequirePermission('roles.manage')
  @ZodApiBody(DeleteOperatorRoleDto)
  @ApiOperation({
    summary: 'Delete a role of my company',
    description:
      'Requires roles.manage. Refused with RESOURCE_IN_USE while anybody holds it, unless reassignToRoleKey ' +
      `names another role the portal may give (the holders are moved in the same transaction). ${RULES}`,
  })
  remove(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: RoleKeyParam,
    @Body() body: DeleteOperatorRoleDto,
    @Req() request: Request,
  ): Promise<{ deleted: true; reassigned: number }> {
    return this.roles.remove(actor, params.roleKey, body, clientRequestInfo(request));
  }
}
