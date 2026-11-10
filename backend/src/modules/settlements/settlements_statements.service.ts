import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { type Connection, type Model, Types } from 'mongoose';
import PDFDocument from 'pdfkit';
import { type ClientRequestInfo } from '../../common/http/client-request-info';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { CSV_BOM, cellText, csvLine } from '../catalogue-shared/catalogue_export_manage.service';
import { AuditedChangeRunner } from '../rbac/services/audited-change.service';
import {
  SETTLEMENT_LINE_MODEL,
  SETTLEMENT_MODEL,
  type SettlementLineRow,
  type SettlementRow,
} from './settlements_core';
import { type SettlementDoc, SettlementsCoreService } from './settlements_admin_manage.service';

/**
 * The words that must travel with every GST statement, in the file itself. The accountant has not
 * signed the rule off (contract C24): until the owner records that sign-off, this is a DRAFT.
 */
export const GST_DRAFT_NOTICE =
  'DRAFT - NOT ACCOUNTANT-APPROVED. Worked from stored bookings and the saved GST percent. For review only: do not file or issue invoices from this.';

export interface GstStatementRow {
  settlementNo: string;
  cycle: string;
  settlementStatus: string;
  operator: string;
  operatorGstin: string;
  kind: string;
  pnr: string;
  route: string;
  farePaise: number;
  gstCollectedPaise: number;
  convenienceFeePaise: number;
  commissionPaise: number;
  gstOnCommissionPaise: number;
  gstPct: number;
}

export interface GstStatement {
  status: 'DRAFT - NOT ACCOUNTANT-APPROVED';
  notice: string;
  cycle: string;
  generatedAt: string;
  gstPctIsFallback: boolean;
  rows: GstStatementRow[];
  totals: {
    farePaise: number;
    gstCollectedPaise: number;
    convenienceFeePaise: number;
    commissionPaise: number;
    gstOnCommissionPaise: number;
  };
}

const rupees = (paise: number): string => (paise / 100).toFixed(2);

@Injectable()
export class SettlementsStatementsService {
  constructor(
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(SETTLEMENT_MODEL) private readonly settlements: Model<SettlementRow>,
    @InjectModel(SETTLEMENT_LINE_MODEL) private readonly lines: Model<SettlementLineRow>,
    private readonly core: SettlementsCoreService,
    private readonly changes: AuditedChangeRunner,
  ) {}

  /** The GST statement as data. `cycle` is a cycle key (YYYY-MM-DD..YYYY-MM-DD); omitted: every settlement. */
  async gstStatement(cycle: string | undefined, now = new Date()): Promise<GstStatement> {
    const settlements = await this.settlements
      .find(cycle ? { cycleKey: cycle } : {})
      .sort({ settlementNo: 1 })
      .lean<SettlementDoc[]>()
      .exec();
    const operatorIds = [...new Set(settlements.map((s) => s.operatorId.toHexString()))].map((id) => new Types.ObjectId(id));
    const operators = operatorIds.length
      ? await this.connection
          .collection<{ _id: Types.ObjectId; contact?: { gstin?: string } }>('operators')
          .find({ _id: { $in: operatorIds } })
          .toArray()
      : [];
    const gstin = new Map(operators.map((o) => [o._id.toHexString(), o.contact?.gstin ?? '']));
    const rows: GstStatementRow[] = [];
    for (const settlement of settlements) {
      const lines = await this.lines.find({ settlementId: settlement._id }).sort({ kind: 1, pnr: 1 }).lean<Array<SettlementLineRow & { _id: Types.ObjectId }>>().exec();
      for (const line of lines) {
        rows.push({
          settlementNo: settlement.settlementNo,
          cycle: settlement.cycleKey,
          settlementStatus: settlement.status,
          operator: settlement.operatorName,
          operatorGstin: gstin.get(settlement.operatorId.toHexString()) ?? '',
          kind: line.kind,
          pnr: line.pnr,
          route: line.routeText,
          farePaise: line.kind === 'BOOKING' ? line.grossPaise : -line.refundPaise,
          gstCollectedPaise: line.gstCollectedPaise,
          convenienceFeePaise: line.convenienceFeePaise,
          commissionPaise: line.commissionPaise,
          gstOnCommissionPaise: line.gstOnCommissionPaise,
          gstPct: settlement.rules.gstPct,
        });
      }
    }
    const sum = (pick: (row: GstStatementRow) => number) => rows.reduce((total, row) => total + pick(row), 0);
    return {
      status: 'DRAFT - NOT ACCOUNTANT-APPROVED',
      notice: GST_DRAFT_NOTICE,
      cycle: cycle ?? 'all cycles',
      generatedAt: now.toISOString(),
      gstPctIsFallback: settlements.some((s) => s.rules.gstPctIsFallback),
      rows,
      totals: {
        farePaise: sum((r) => r.farePaise),
        gstCollectedPaise: sum((r) => r.gstCollectedPaise),
        convenienceFeePaise: sum((r) => r.convenienceFeePaise),
        commissionPaise: sum((r) => r.commissionPaise),
        gstOnCommissionPaise: sum((r) => r.gstOnCommissionPaise),
      },
    };
  }

  /** The statement as a CSV whose first row says it is a draft; the download is audited. */
  async gstStatementFile(
    actor: AuthenticatedUserActor,
    client: ClientRequestInfo,
    cycle: string | undefined,
  ): Promise<{ fileName: string; body: Buffer; statement: GstStatement }> {
    const statement = await this.gstStatement(cycle);
    const out: string[] = [
      csvLine([statement.notice]),
      csvLine([`Cycle: ${statement.cycle}`, `Generated: ${statement.generatedAt}`, statement.gstPctIsFallback ? 'GST percent: fallback 18% was used (Payout and fees not saved)' : '']),
      csvLine([
        'Settlement', 'Cycle', 'Settlement status', 'Operator', 'Operator GSTIN', 'Line', 'PNR', 'Route',
        'Fare (Rs, incl. commission; refunds negative)', 'GST collected from customer (Rs)', 'Convenience fee (Rs)',
        'Commission (Rs, reversals negative)', 'GST on commission (Rs)', 'GST percent used',
      ]),
    ];
    for (const row of statement.rows) {
      out.push(
        csvLine(
          [
            row.settlementNo, row.cycle, row.settlementStatus, row.operator, row.operatorGstin, row.kind, row.pnr, row.route,
            rupees(row.farePaise), rupees(row.gstCollectedPaise), rupees(row.convenienceFeePaise), rupees(row.commissionPaise),
            rupees(row.gstOnCommissionPaise), String(row.gstPct),
          ].map(cellText),
        ),
      );
    }
    const t = statement.totals;
    out.push(csvLine(['TOTAL', '', '', '', '', '', '', '', rupees(t.farePaise), rupees(t.gstCollectedPaise), rupees(t.convenienceFeePaise), rupees(t.commissionPaise), rupees(t.gstOnCommissionPaise), '']));
    out.push(csvLine([statement.notice]));
    await this.changes.run<{ _id: Types.ObjectId }>({
      actor,
      client,
      action: 'gst-statement.downloaded',
      entityType: 'gst_statement',
      before: {},
      apply: () => Promise.resolve({ _id: new Types.ObjectId() }),
      describe: () => ({ cycle: statement.cycle, rows: statement.rows.length, status: statement.status }),
    });
    return {
      fileName: `gst-statement-DRAFT-${(cycle ?? 'all').replace(/\.\./g, '_to_')}.csv`,
      body: Buffer.from(CSV_BOM + out.join('\r\n') + '\r\n', 'utf8'),
      statement,
    };
  }

  /** One settlement as a PDF statement for the operator (and for staff). Rupee sign is not in the PDF fonts: "Rs". */
  async statementPdf(id: string, onlyOperator?: Types.ObjectId): Promise<{ fileName: string; body: Buffer }> {
    const detail = await this.core.detail(id, onlyOperator);
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
    const rs = (paise: number) => `${paise < 0 ? '-' : ''}Rs ${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    doc.fontSize(18).text('Abra Travels - settlement statement');
    doc.moveDown(0.3).fontSize(11).text(`${detail.settlementNo}   ${detail.operator}`);
    doc.text(`Cycle ${detail.cycleFrom} to ${detail.cycleTo}   Status ${detail.status}   Mode ${detail.mode}`);
    if (detail.paymentReference) doc.text(`Paid ${detail.paidAt ?? ''}   Reference ${detail.paymentReference}`);
    doc.moveDown();
    const rows: Array<[string, string]> = [
      ['Gross (fare paid by customers)', rs(detail.grossPaise)],
      ['Abra commission', `- ${rs(detail.commissionPaise)}`],
      ['Refunds you bore', `- ${rs(detail.refundsPaise)}`],
      ['Adjustments', rs(detail.adjustmentsPaise)],
      ['Carried forward from earlier', rs(detail.carriedForwardPaise)],
      ['Net payable', rs(detail.netPaise)],
    ];
    for (const [label, value] of rows) {
      doc.fontSize(11).text(label, 40, doc.y, { continued: true, width: 330 }).text(value, { align: 'right' });
    }
    doc.moveDown().fontSize(12).text('Lines');
    doc.fontSize(9);
    for (const line of detail.lines) {
      doc.text(`${line.kind === 'REFUND' ? 'Refund ' : ''}${line.pnr}  ${line.route}   fare ${rs(line.farePaise)}   commission ${rs(line.commissionPaise)}   refund ${rs(line.refundPaise)}   you get ${rs(line.operatorGetsPaise)}`);
    }
    doc.moveDown().fontSize(8).fillColor('#5C6F82').text(
      'GST and the convenience fee are collected by Abra Travels and are not part of the operator payout. net = gross - commission - refunds + adjustments + carried forward.',
    );
    doc.end();
    return { fileName: `${detail.settlementNo}-statement.pdf`, body: await done };
  }
}
