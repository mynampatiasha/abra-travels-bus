import * as fs from 'node:fs';
import * as path from 'node:path';
import type PDFDocument from 'pdfkit';

type Doc = InstanceType<typeof PDFDocument>;

export interface RegisteredPdfFonts {
  regular: string;
  bold: string;
  hasIndianSupport: boolean;
}

/**
 * Registers Nirmala UI TrueType fonts if available on the system or in the assets folder.
 * Nirmala UI covers Latin, the Indian Rupee sign (₹), and all official Indian scripts
 * (Devanagari, Telugu, Tamil, Bengali, Kannada, Malayalam, Gujarati, Gurmukhi, Odia).
 * When not available, falls back safely to Helvetica.
 */
export function registerIndianFonts(doc: Doc): RegisteredPdfFonts {
  const candidateRegular = [
    path.resolve(__dirname, '../../assets/fonts/Nirmala.ttf'),
    path.resolve(__dirname, '../../../src/assets/fonts/Nirmala.ttf'),
    path.resolve(process.cwd(), 'src/assets/fonts/Nirmala.ttf'),
    path.resolve(process.cwd(), 'backend/src/assets/fonts/Nirmala.ttf'),
    'C:\\Windows\\Fonts\\Nirmala.ttf',
  ];
  const candidateBold = [
    path.resolve(__dirname, '../../assets/fonts/NirmalaB.ttf'),
    path.resolve(__dirname, '../../../src/assets/fonts/NirmalaB.ttf'),
    path.resolve(process.cwd(), 'src/assets/fonts/NirmalaB.ttf'),
    path.resolve(process.cwd(), 'backend/src/assets/fonts/NirmalaB.ttf'),
    'C:\\Windows\\Fonts\\NirmalaB.ttf',
  ];

  let regFile: string | null = null;
  let boldFile: string | null = null;

  for (const c of candidateRegular) {
    if (fs.existsSync(c)) {
      regFile = c;
      break;
    }
  }
  for (const c of candidateBold) {
    if (fs.existsSync(c)) {
      boldFile = c;
      break;
    }
  }

  if (regFile && boldFile) {
    try {
      doc.registerFont('Nirmala', regFile);
      doc.registerFont('Nirmala-Bold', boldFile);
      return { regular: 'Nirmala', bold: 'Nirmala-Bold', hasIndianSupport: true };
    } catch {
      // Fallback to standard PDF fonts
    }
  }

  return { regular: 'Helvetica', bold: 'Helvetica-Bold', hasIndianSupport: false };
}
