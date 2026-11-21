import {
  Body,
  Controller,
  UseGuards,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Response } from 'express';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { PlatformStaffGuard } from './platform_staff.guard';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { DriverRulesAdminManageService } from './driver_rules_admin_manage.service';
import {
  AddQuestionDto,
  CreateReportTypeDto,
  CreateRuleItemDto,
  ReorderItemsDto,
  ReorderQuestionsDto,
  UpdateReportTypeDto,
  UpdateRuleItemDto,
} from './dto/driver_rules.dto';

@ApiTags('Admin Driver Rules')
@Controller('admin/driver-rules')
@UseGuards(PlatformStaffGuard)
export class DriverRulesAdminManageController {
  constructor(private readonly service: DriverRulesAdminManageService) {}

  @Get()
  @RequirePermission('driver-rules.read')
  @ApiOperation({ summary: 'Get Abra default driver rules and report templates' })
  async getDefaults() {
    return this.service.getDefaults();
  }

  @Post('push-minimum')
  @HttpCode(200)
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Push locked Abra minimum items to every operator' })
  async pushMinimum(@CurrentActor() actor: AuthenticatedUserActor) {
    return this.service.pushMinimum(actor);
  }

  @Get('export')
  @RequirePermission('driver-rules.export')
  @ApiOperation({ summary: 'Export rule defaults as CSV' })
  async exportCsv(@Res() res: Response) {
    const file = await this.service.exportCsv();
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.data);
  }

  @Post('defaults/items')
  @HttpCode(200)
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Add a new checklist item to defaults' })
  @ZodApiBody(CreateRuleItemDto)
  async addItem(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: CreateRuleItemDto,
  ) {
    return this.service.addItem(body, actor);
  }

  @Patch('defaults/items/:id')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Edit an existing checklist item in defaults' })
  @ZodApiBody(UpdateRuleItemDto)
  async updateItem(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Query('kind') kind: 'pre' | 'end' = 'pre',
    @Body() body: UpdateRuleItemDto,
  ) {
    return this.service.updateItem(kind, id, body, actor);
  }

  @Patch('defaults/items/:id/active')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Toggle active status for a checklist item' })
  async toggleActive(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Query('kind') kind: 'pre' | 'end' = 'pre',
  ) {
    return this.service.toggleItemActive(kind, id, actor);
  }

  @Patch('defaults/order')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Reorder checklist items in defaults' })
  @ZodApiBody(ReorderItemsDto)
  async reorderItems(@Body() body: ReorderItemsDto) {
    return this.service.reorderItems(body.kind, body.itemIds);
  }

  @Delete('defaults/items/:id')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Remove a checklist item from defaults' })
  async deleteItem(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Query('kind') kind: 'pre' | 'end' = 'pre',
  ) {
    return this.service.deleteItem(kind, id, actor);
  }

  @Post('defaults/reports')
  @HttpCode(200)
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Add a report template to defaults' })
  @ZodApiBody(CreateReportTypeDto)
  async addReportType(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: CreateReportTypeDto,
  ) {
    return this.service.addReportType(body, actor);
  }

  @Patch('defaults/reports/:id')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Edit a report template in defaults' })
  @ZodApiBody(UpdateReportTypeDto)
  async updateReportType(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: UpdateReportTypeDto,
  ) {
    return this.service.updateReportType(id, body, actor);
  }

  @Patch('defaults/reports/:id/active')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Toggle active status of a report template' })
  async toggleReportActive(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    return this.service.toggleReportTypeActive(id, actor);
  }

  @Delete('defaults/reports/:id')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Remove a report template from defaults' })
  async deleteReportType(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    return this.service.deleteReportType(id, actor);
  }

  @Post('defaults/reports/:id/questions')
  @HttpCode(200)
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Add a question to a report template' })
  @ZodApiBody(AddQuestionDto)
  async addQuestion(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: AddQuestionDto,
  ) {
    return this.service.addQuestion(id, body, actor);
  }

  @Delete('defaults/reports/:id/questions/:qid')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Remove a question from a report template' })
  async deleteQuestion(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Param('qid') qid: string,
  ) {
    return this.service.deleteQuestion(id, qid, actor);
  }

  @Patch('defaults/reports/:id/questions/order')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Reorder questions in a report template' })
  @ZodApiBody(ReorderQuestionsDto)
  async reorderQuestions(
    @Param('id') id: string,
    @Body() body: ReorderQuestionsDto,
  ) {
    return this.service.reorderQuestions(id, body.questionIds);
  }
}
