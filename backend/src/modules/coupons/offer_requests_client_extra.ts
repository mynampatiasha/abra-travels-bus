import { Controller, Get, Param, Res, StreamableFile } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Response } from 'express';
import { AuthenticatedOnly } from '../../common/decorators/authenticated-only.decorator';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { ApiException } from '../../common/errors/api-exception';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import { csvOf, rupees as rupeesText } from '../reports/report_ranges';
import { type OfferRequestView, OfferRequestsService } from './offer_requests.service';

/** Operator offer requests: view one and export (master plan E.15). Own operator only (listMine). */
@ApiTags('coupons')
@AuthenticatedOnly()
@Controller('client/offer-requests')
export class OfferRequestsClientExtraController {
  constructor(private readonly requests: OfferRequestsService) {}

  @Get('export')
  @RequirePermission('offers.read')
  @ApiOperation({ summary: 'Your offer requests as a CSV file' })
  async exportMine(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const rows = await this.requests.listMine(actor);
    const csv = csvOf(
      ['Code', 'Title', 'Type', 'Value', 'Starts', 'Ends', 'Status', 'Decision note', 'Used'],
      rows.map((r) => [
        r.code,
        r.title,
        r.discountType,
        r.discountType === 'PERCENT' ? `${r.value / 100}%` : rupeesText(r.value),
        r.startsAt.slice(0, 10),
        r.endsAt.slice(0, 10),
        r.status,
        r.decisionNote ?? '',
        r.coupon?.usedCount ?? 0,
      ]),
    );
    response.setHeader('Content-Disposition', 'attachment; filename="offer-requests.csv"');
    response.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(Buffer.from(`\uFEFF${csv}`, 'utf8'), {
      type: 'text/csv; charset=utf-8',
    });
  }

  @Get(':id')
  @RequirePermission('offers.read')
  @ApiOperation({ summary: "One of your offer requests (another operator's answers 404)" })
  async getMine(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param('id') id: string,
  ): Promise<OfferRequestView> {
    const found = (await this.requests.listMine(actor)).find((r) => r.id === id);
    if (!found) throw new ApiException('RESOURCE_NOT_FOUND', 'Offer request not found.');
    return found;
  }
}
