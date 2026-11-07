import {
  Body,
  Controller,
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
import { ApiException } from '../../common/errors/api-exception';
import { ZodApiBody } from '../../common/openapi/zod-api-body';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { DriverRulesClientManageService } from './driver_rules_client_manage.service';
import {
  AddQuestionDto,
  CreateReportTypeDto,
  CreateRuleItemDto,
  ReorderItemsDto,
  ReorderQuestionsDto,
  UpdateReportTypeDto,
  UpdateRuleItemDto,
} from './dto/driver_rules.dto';

@ApiTags('Client Driver Rules')
@Controller('client/driver-rules')
export class DriverRulesClientManageController {
  constructor(private readonly service: DriverRulesClientManageService) {}

  private getOperatorId(actor: AuthenticatedUserActor): string {
    const opId = actor.operatorId ?? (actor.dataScope?.operatorIds ? actor.dataScope.operatorIds[0] : undefined);
    if (!opId) {
      throw new ApiException('PERMISSION_DENIED', 'Operator context is required.');
    }
    return typeof opId === 'string' ? opId : (opId as any).toHexString();
  }

  @Get()
  @RequirePermission('driver-rules.read')
  @ApiOperation({ summary: 'Get driver rules and report templates for this operator' })
  async getRules(@CurrentActor() actor: AuthenticatedUserActor) {
    const operatorId = this.getOperatorId(actor);
    return this.service.getRules(operatorId);
  }

  @Post('reset')
  @HttpCode(200)
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Reset this operator’s driver rules to Abra defaults' })
  async resetToDefaults(@CurrentActor() actor: AuthenticatedUserActor) {
    const operatorId = this.getOperatorId(actor);
    return this.service.resetToDefaults(operatorId, actor);
  }

  @Get('export')
  @RequirePermission('driver-rules.export')
  @ApiOperation({ summary: 'Export operator rules as CSV' })
  async exportCsv(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Res() res: Response,
  ) {
    const operatorId = this.getOperatorId(actor);
    const file = await this.service.exportCsv(operatorId);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.data);
  }

  @Post('items')
  @HttpCode(200)
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Add a new checklist item for this operator' })
  @ZodApiBody(CreateRuleItemDto)
  async addItem(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: CreateRuleItemDto,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.addItem(operatorId, body, actor);
  }

  @Patch('items/:id')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Edit an existing checklist item for this operator' })
  @ZodApiBody(UpdateRuleItemDto)
  async updateItem(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Query('kind') kind: 'pre' | 'end' = 'pre',
    @Body() body: UpdateRuleItemDto,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.updateItem(operatorId, kind, id, body, actor);
  }

  @Patch('items/:id/active')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Toggle active status for a checklist item' })
  async toggleActive(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Query('kind') kind: 'pre' | 'end' = 'pre',
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.toggleItemActive(operatorId, kind, id, actor);
  }

  @Patch('order')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Reorder checklist items for this operator' })
  @ZodApiBody(ReorderItemsDto)
  async reorderItems(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: ReorderItemsDto,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.reorderItems(operatorId, body.kind, body.itemIds);
  }

  @Delete('items/:id')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Remove a checklist item for this operator' })
  async deleteItem(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Query('kind') kind: 'pre' | 'end' = 'pre',
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.deleteItem(operatorId, kind, id, actor);
  }

  @Post('reports')
  @HttpCode(200)
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Add a report template for this operator' })
  @ZodApiBody(CreateReportTypeDto)
  async addReportType(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Body() body: CreateReportTypeDto,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.addReportType(operatorId, body, actor);
  }

  @Patch('reports/:id')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Edit a report template for this operator' })
  @ZodApiBody(UpdateReportTypeDto)
  async updateReportType(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: UpdateReportTypeDto,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.updateReportType(operatorId, id, body, actor);
  }

  @Patch('reports/:id/active')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Toggle active status of a report template' })
  async toggleReportActive(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.toggleReportTypeActive(operatorId, id, actor);
  }

  @Delete('reports/:id')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Remove a report template for this operator' })
  async deleteReportType(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.deleteReportType(operatorId, id, actor);
  }

  @Post('reports/:id/questions')
  @HttpCode(200)
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Add a question to a report template' })
  @ZodApiBody(AddQuestionDto)
  async addQuestion(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: AddQuestionDto,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.addQuestion(operatorId, id, body, actor);
  }

  @Delete('reports/:id/questions/:qid')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Remove a question from a report template' })
  async deleteQuestion(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Param('qid') qid: string,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.deleteQuestion(operatorId, id, qid, actor);
  }

  @Patch('reports/:id/questions/order')
  @RequirePermission('driver-rules.manage')
  @ApiOperation({ summary: 'Reorder questions in a report template' })
  @ZodApiBody(ReorderQuestionsDto)
  async reorderQuestions(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
    @Body() body: ReorderQuestionsDto,
  ) {
    const operatorId = this.getOperatorId(actor);
    return this.service.reorderQuestions(operatorId, id, body.questionIds);
  }
}
