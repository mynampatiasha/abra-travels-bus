import PDFDocument from 'pdfkit';
import { type TripManifestView } from './trips_client_manage.service';

const CHECK_WORDS: Record<string, string> = {
  CHECKED_IN: 'Boarded',
  NO_SHOW: 'No-show',
  NOT_YET: '',
};

/** Printable passenger list of one trip (A4 landscape): seat, passenger, PNR, phone, boarding point, check-in. */
export function renderManifestPdf(view: TripManifestView): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const when = view.trip.departureAt
      ? new Date(view.trip.departureAt).toLocaleString('en-IN', {
          timeZone: 'Asia/Kolkata',
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : '';
    doc.fontSize(16).text(`Passenger manifest ${view.trip.code}`);
    doc
      .fontSize(10)
      .fillColor('#475569')
      .text(`${view.trip.route}  ·  ${when}  ·  ${view.message}`);
    doc.moveDown(0.8).fillColor('#000000');
    const cols: Array<[string, number]> = [
      ['Seat', 50],
      ['Passenger', 170],
      ['Age', 35],
      ['Gender', 55],
      ['PNR', 90],
      ['Phone', 95],
      ['Boarding point', 160],
      ['Check-in', 70],
    ];
    const row = (cells: string[], bold = false) => {
      const y = doc.y;
      let x = doc.page.margins.left;
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
      cells.forEach((cell, i) => {
        const width = cols[i]?.[1] ?? 60;
        doc.text(cell, x, y, { width: width - 6, ellipsis: true, lineBreak: false });
        x += width;
      });
      doc.moveDown(0.9);
      if (doc.y > doc.page.height - doc.page.margins.bottom - 20) doc.addPage();
    };
    row(
      cols.map((c) => c[0]),
      true,
    );
    for (const p of view.passengers) {
      row([
        p.seat,
        p.name,
        String(p.age),
        p.gender,
        p.pnr,
        p.mobile,
        p.boardingPoint,
        CHECK_WORDS[p.checkIn] ?? p.checkIn,
      ]);
    }
    if (view.passengers.length === 0) doc.text('No bookings yet.');
    doc.end();
  });
}
