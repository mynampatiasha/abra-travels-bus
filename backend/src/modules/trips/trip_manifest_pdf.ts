import PDFDocument from 'pdfkit';
import { formatIndiaDayTime } from '../../common/format/india-time';
import { registerIndianFonts } from '../../common/pdf/pdf_fonts';
import { ABRA_LOGO_PNG_BASE64 } from '../tickets/ticket_logo';
import { type TripManifestView } from './trips_client_manage.service';

const NAVY = '#12304A';
const BLUE = '#1677C8';
const SKY = '#36BDF5';
const INK = '#0F2233';
const MUTED = '#5C6F82';
const LINE = '#D9E2EA';
const SOFT = '#F2F7FB';
const ROW_ALT = '#F8FAFC';
const GREEN = '#1B8A5A';
const RED = '#DC2626';

const CHECK_WORDS: Record<string, { label: string; color: string }> = {
  CHECKED_IN: { label: 'Boarded', color: GREEN },
  NO_SHOW: { label: 'No-show', color: RED },
  NOT_YET: { label: 'Pending', color: MUTED },
};

interface TableCol {
  title: string;
  width: number;
  align?: 'left' | 'center' | 'right';
}

const COLS: TableCol[] = [
  { title: 'SEAT', width: 45, align: 'center' },
  { title: 'PASSENGER NAME', width: 165, align: 'left' },
  { title: 'AGE/SEX', width: 55, align: 'center' },
  { title: 'PNR', width: 80, align: 'left' },
  { title: 'PHONE', width: 95, align: 'left' },
  { title: 'BOARDING POINT', width: 165, align: 'left' },
  { title: 'CHECK-IN', width: 90, align: 'center' },
  { title: 'SIGN / REMARKS', width: 90, align: 'left' },
];

/**
 * Printable passenger manifest of one trip (A4 landscape):
 * Official Abra logo, trip code, route, bus registration, assigned driver,
 * departure in India time (Asia/Kolkata), tabular passenger list with Indian-language
 * font support, and summary totals (booked, boarded, no-show, pending, vacant).
 */
export function renderManifestPdf(view: TripManifestView): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      bufferPages: true,
      size: 'A4',
      layout: 'landscape',
      margin: 28,
      info: {
        Title: `Passenger Manifest ${view.trip.code || ''}`,
        Author: 'Abra Travels',
        Subject: `Trip ${view.trip.code || ''} - ${view.trip.route || ''}`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const fonts = registerIndianFonts(doc);

    const W = doc.page.width;
    const H = doc.page.height;
    const left = 28;
    const right = W - 28;
    const inner = right - left;

    const departureIST = view.trip.departureAt
      ? formatIndiaDayTime(view.trip.departureAt)
      : 'Not scheduled';

    // Helper to draw the header on any page
    const drawHeader = (isFirstPage = false) => {
      // Header banner
      doc.save().rect(0, 0, W, 58).fill(NAVY);
      doc.rect(0, 58, W, 3).fill(SKY).restore();

      // Logo
      try {
        doc.save().roundedRect(left, 8, 42, 42, 8).fill('#FFFFFF').restore();
        doc.image(Buffer.from(ABRA_LOGO_PNG_BASE64, 'base64'), left + 3, 11, {
          fit: [36, 36],
          align: 'center',
          valign: 'center',
        });
      } catch {
        // Fallback if logo rendering fails
      }

      // Title
      doc.font(fonts.bold).fontSize(16).fillColor('#FFFFFF').text('Abra Travels', left + 52, 12, { lineBreak: false });
      doc.font(fonts.regular).fontSize(8.5).fillColor('#B9D3E8').text('PASSENGER MANIFEST & CONDUCTOR CHECK-IN SHEET', left + 52, 34, { lineBreak: false });

      // Right metadata
      const tripCodeText = view.trip.code ? `TRIP: ${view.trip.code}` : 'TRIP MANIFEST';
      doc.font(fonts.bold).fontSize(14).fillColor('#FFFFFF').text(tripCodeText, right - 260, 13, { width: 260, align: 'right', lineBreak: false });
      doc.font(fonts.regular).fontSize(8).fillColor('#B9D3E8').text(`Departure: ${departureIST}`, right - 260, 34, { width: 260, align: 'right', lineBreak: false });
    };

    // Draw trip summary card (first page only)
    const drawTripCard = (topY: number): number => {
      const cardH = 40;
      doc.save().roundedRect(left, topY, inner, cardH, 6).fill(SOFT);
      doc.lineWidth(0.8).strokeColor(LINE).stroke().restore();

      const colW = inner / 4;
      const meta = [
        { label: 'ROUTE', value: view.trip.route || '-' },
        { label: 'DEPARTURE (IST)', value: departureIST },
        { label: 'BUS / VEHICLE', value: `${view.trip.bus || '-'}${view.trip.busType ? ' (' + view.trip.busType + ')' : ''}` },
        { label: 'ASSIGNED DRIVER', value: view.trip.driver || 'Not assigned' },
      ];

      meta.forEach((item, i) => {
        const mx = left + i * colW + 10;
        doc.font(fonts.bold).fontSize(7.5).fillColor(MUTED).text(item.label, mx, topY + 7, { lineBreak: false });
        doc.font(fonts.bold).fontSize(10).fillColor(INK).text(item.value, mx, topY + 20, { width: colW - 16, ellipsis: true, lineBreak: false });
      });

      return topY + cardH + 10;
    };

    // Table header row
    const drawTableHeader = (topY: number): number => {
      const headerH = 20;
      doc.save().rect(left, topY, inner, headerH).fill(NAVY).restore();
      let cx = left;
      for (const col of COLS) {
        doc.font(fonts.bold).fontSize(8).fillColor('#FFFFFF');
        doc.text(col.title, cx + 4, topY + 6, {
          width: col.width - 8,
          align: col.align ?? 'left',
          lineBreak: false,
        });
        cx += col.width;
      }
      return topY + headerH;
    };

    // First page setup
    drawHeader(true);
    let curY = drawTripCard(68);
    curY = drawTableHeader(curY);

    const rowH = 20;
    const bookedCount = view.passengers.length;
    let boardedCount = 0;
    let noShowCount = 0;

    for (let idx = 0; idx < view.passengers.length; idx++) {
      const p = view.passengers[idx];
      if (!p) continue;
      if (p.checkIn === 'CHECKED_IN') boardedCount++;
      if (p.checkIn === 'NO_SHOW') noShowCount++;

      // Page break check
      if (curY + rowH > H - 55) {
        doc.addPage({ size: 'A4', layout: 'landscape', margin: 28 });
        drawHeader(false);
        curY = drawTableHeader(68);
      }

      // Alternating background
      if (idx % 2 === 1) {
        doc.save().rect(left, curY, inner, rowH).fill(ROW_ALT).restore();
      }
      doc.save().lineWidth(0.5).strokeColor(LINE).moveTo(left, curY + rowH).lineTo(right, curY + rowH).stroke().restore();

      const sexChar = p.gender ? p.gender.charAt(0).toUpperCase() : '-';
      const ageSex = `${p.age || '-'} / ${sexChar}`;
      const statusInfo = CHECK_WORDS[p.checkIn] ?? { label: p.checkIn || 'Pending', color: MUTED };

      let cx = left;
      // 1. Seat
      doc.font(fonts.bold).fontSize(9).fillColor(INK).text(p.seat, cx + 4, curY + 5, { width: COLS[0]!.width - 8, align: 'center', lineBreak: false });
      cx += COLS[0]!.width;

      // 2. Passenger Name (supports Indian languages via Noto font)
      doc.font(fonts.fontForText(p.name)).fontSize(9).fillColor(INK).text(p.name, cx + 4, curY + 5, { width: COLS[1]!.width - 8, ellipsis: true, lineBreak: false });
      cx += COLS[1]!.width;

      // 3. Age/Sex
      doc.font(fonts.regular).fontSize(8.5).fillColor(MUTED).text(ageSex, cx + 4, curY + 5, { width: COLS[2]!.width - 8, align: 'center', lineBreak: false });
      cx += COLS[2]!.width;

      // 4. PNR
      doc.font(fonts.bold).fontSize(8.5).fillColor(BLUE).text(p.pnr, cx + 4, curY + 5, { width: COLS[3]!.width - 8, lineBreak: false });
      cx += COLS[3]!.width;

      // 5. Phone
      doc.font(fonts.regular).fontSize(8.5).fillColor(INK).text(p.mobile || '-', cx + 4, curY + 5, { width: COLS[4]!.width - 8, lineBreak: false });
      cx += COLS[4]!.width;

      // 6. Boarding Point
      doc.font(fonts.regular).fontSize(8.5).fillColor(INK).text(p.boardingPoint || '-', cx + 4, curY + 5, { width: COLS[5]!.width - 8, ellipsis: true, lineBreak: false });
      cx += COLS[5]!.width;

      // 7. Check-in status
      doc.font(fonts.bold).fontSize(8.5).fillColor(statusInfo.color).text(statusInfo.label, cx + 4, curY + 5, { width: COLS[6]!.width - 8, align: 'center', lineBreak: false });
      cx += COLS[6]!.width;

      // 8. Sign / Remarks outline box
      doc.save().roundedRect(cx + 6, curY + 2, COLS[7]!.width - 12, rowH - 4, 3).lineWidth(0.5).strokeColor(LINE).stroke().restore();

      curY += rowH;
    }

    if (view.passengers.length === 0) {
      doc.save().rect(left, curY, inner, 36).fill(SOFT).restore();
      doc.font(fonts.regular).fontSize(10).fillColor(MUTED).text('No bookings recorded for this trip yet.', left, curY + 12, { width: inner, align: 'center' });
      curY += 36;
    }

    // --- Totals Summary Bar ---
    const pendingCount = bookedCount - boardedCount - noShowCount;
    const totalCapacity = view.totalSeats ?? 0;
    const vacantCount = totalCapacity > 0 ? Math.max(0, totalCapacity - bookedCount) : 0;

    const summaryH = 26;
    if (curY + summaryH + 30 > H) {
      doc.addPage({ size: 'A4', layout: 'landscape', margin: 28 });
      drawHeader(false);
      curY = 74;
    } else {
      curY += 10;
    }

    doc.save().roundedRect(left, curY, inner, summaryH, 4).fill(SOFT);
    doc.lineWidth(0.8).strokeColor(LINE).stroke().restore();

    const summaryParts: string[] = [
      `Total Booked: ${bookedCount}`,
      `Boarded: ${boardedCount}`,
      `No-show: ${noShowCount}`,
      `Pending: ${pendingCount}`,
    ];
    if (totalCapacity > 0) {
      summaryParts.push(`Bus Capacity: ${totalCapacity}`);
      summaryParts.push(`Vacant Seats: ${vacantCount}`);
    }

    const summaryText = summaryParts.join('   |   ');
    doc.font(fonts.bold).fontSize(9).fillColor(INK).text(summaryText, left + 12, curY + 8, { width: inner - 24, align: 'center', lineBreak: false });

    // --- Footer on all pages ---
    const range = doc.bufferedPageRange();
    for (let pIdx = 0; pIdx < range.count; pIdx++) {
      doc.switchToPage(pIdx);
      const footY = H - 22;
      doc.save().lineWidth(0.5).strokeColor(LINE).moveTo(left, footY - 4).lineTo(right, footY - 4).stroke().restore();
      doc.font(fonts.regular).fontSize(7.5).fillColor(MUTED);
      doc.text('Abra Travels Conductor Copy  ·  Confidential Passenger Information  ·  Times in Asia/Kolkata (IST)', left, footY, { lineBreak: false });
      doc.text(`Page ${pIdx + 1} of ${range.count}`, right - 120, footY, { width: 120, align: 'right', lineBreak: false });
    }

    doc.end();
  });
}
