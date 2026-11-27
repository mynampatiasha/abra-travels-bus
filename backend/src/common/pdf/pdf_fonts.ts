import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type PDFDocument from 'pdfkit';

type Doc = InstanceType<typeof PDFDocument>;

export interface RegisteredPdfFonts {
  regular: string;
  bold: string;
  hasIndianSupport: boolean;
  fontForText: (text: string, isBold?: boolean) => string;
}

function findFont(filename: string): string | null {
  const candidates = [
    path.resolve(__dirname, '../../assets/fonts', filename),
    path.resolve(__dirname, '../../../src/assets/fonts', filename),
    path.resolve(process.cwd(), 'src/assets/fonts', filename),
    path.resolve(process.cwd(), 'backend/src/assets/fonts', filename),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      return c;
    }
  }
  return null;
}

interface GposAnchor {
  xCoordinate: number;
  yCoordinate: number;
}
interface GposProcessorPrototype {
  getAnchor(anchor: GposAnchor | null): { x: number; y: number };
  __abraNullAnchorSafe?: boolean;
}
interface LaidOutFont {
  layout(text: string): unknown;
  _layoutEngine?: { engine?: { GPOSProcessor?: object } };
}

/**
 * fontkit (used by pdfkit) crashes on mark-positioning entries whose anchor is
 * empty ("Cannot read properties of null (reading 'xCoordinate')"). The OpenType
 * spec allows an empty anchor; Noto Sans Telugu and Malayalam use it. This makes
 * fontkit treat an empty anchor as "no offset", in memory only, once per process.
 * Nothing on disk is changed.
 */
function makeFontkitNullAnchorSafe(fontFile: string | null): void {
  if (!fontFile) return;
  try {
    // The same fontkit instance pdfkit uses
    const requireFromPdfkit = createRequire(require.resolve('pdfkit'));
    const fontkit = requireFromPdfkit('fontkit') as { openSync(file: string): LaidOutFont };
    const font = fontkit.openSync(fontFile);
    try {
      font.layout('\u0C15');
    } catch {
      // The first layout may already hit the empty anchor: the engine exists anyway
    }
    const processor = font._layoutEngine?.engine?.GPOSProcessor;
    if (!processor) return;
    const proto = Object.getPrototypeOf(processor) as GposProcessorPrototype;
    if (proto.__abraNullAnchorSafe) return;
    const original = proto.getAnchor;
    proto.getAnchor = function getAnchor(this: unknown, anchor: GposAnchor | null) {
      if (!anchor) return { x: 0, y: 0 };
      return original.call(this, anchor);
    };
    proto.__abraNullAnchorSafe = true;
  } catch {
    // Without the fix, text in these two scripts falls back to the Latin font (see fontForText)
  }
}

/**
 * Registers Google Noto TrueType fonts (SIL Open Font License) for Latin, Rupee (₹),
 * and all 9 supported Indian languages (Hindi, Marathi, Telugu, Kannada, Tamil,
 * Malayalam, Bengali).
 * When not available, falls back safely to Helvetica.
 */
export function registerIndianFonts(doc: Doc): RegisteredPdfFonts {
  const registered = new Set<string>();

  const tryRegister = (name: string, filename: string): boolean => {
    const filePath = findFont(filename);
    if (!filePath) return false;
    try {
      doc.registerFont(name, filePath);
      registered.add(name);
      return true;
    } catch {
      return false;
    }
  };

  makeFontkitNullAnchorSafe(findFont('NotoSansTelugu-Regular.ttf'));

  const hasRegular = tryRegister('NotoSans', 'NotoSans-Regular.ttf');
  const hasBold = tryRegister('NotoSans-Bold', 'NotoSans-Bold.ttf');

  // Script-specific Noto Sans fonts for Indian languages
  tryRegister('NotoSansDevanagari', 'NotoSansDevanagari-Regular.ttf');
  tryRegister('NotoSansDevanagari-Bold', 'NotoSansDevanagari-Bold.ttf');
  tryRegister('NotoSansTelugu', 'NotoSansTelugu-Regular.ttf');
  tryRegister('NotoSansTelugu-Bold', 'NotoSansTelugu-Bold.ttf');
  tryRegister('NotoSansKannada', 'NotoSansKannada-Regular.ttf');
  tryRegister('NotoSansKannada-Bold', 'NotoSansKannada-Bold.ttf');
  tryRegister('NotoSansTamil', 'NotoSansTamil-Regular.ttf');
  tryRegister('NotoSansTamil-Bold', 'NotoSansTamil-Bold.ttf');
  tryRegister('NotoSansMalayalam', 'NotoSansMalayalam-Regular.ttf');
  tryRegister('NotoSansMalayalam-Bold', 'NotoSansMalayalam-Bold.ttf');
  tryRegister('NotoSansBengali', 'NotoSansBengali-Regular.ttf');
  tryRegister('NotoSansBengali-Bold', 'NotoSansBengali-Bold.ttf');

  const regular = hasRegular ? 'NotoSans' : 'Helvetica';
  const bold = hasBold ? 'NotoSans-Bold' : 'Helvetica-Bold';
  const hasIndianSupport = hasRegular && hasBold;

  const fontForText = (text: string, isBold = false): string => {
    if (!text || !hasIndianSupport) return isBold ? bold : regular;

    // Detect Indian scripts by Unicode block
    if (/[\u0900-\u097F]/.test(text)) {
      const name = isBold ? 'NotoSansDevanagari-Bold' : 'NotoSansDevanagari';
      if (registered.has(name)) return name;
    }
    if (/[\u0C00-\u0C7F]/.test(text)) {
      const name = isBold ? 'NotoSansTelugu-Bold' : 'NotoSansTelugu';
      if (registered.has(name)) return name;
    }
    if (/[\u0C80-\u0CFF]/.test(text)) {
      const name = isBold ? 'NotoSansKannada-Bold' : 'NotoSansKannada';
      if (registered.has(name)) return name;
    }
    if (/[\u0B80-\u0BFF]/.test(text)) {
      const name = isBold ? 'NotoSansTamil-Bold' : 'NotoSansTamil';
      if (registered.has(name)) return name;
    }
    if (/[\u0D00-\u0D7F]/.test(text)) {
      const name = isBold ? 'NotoSansMalayalam-Bold' : 'NotoSansMalayalam';
      if (registered.has(name)) return name;
    }
    if (/[\u0980-\u09FF]/.test(text)) {
      const name = isBold ? 'NotoSansBengali-Bold' : 'NotoSansBengali';
      if (registered.has(name)) return name;
    }

    return isBold ? bold : regular;
  };

  return { regular, bold, hasIndianSupport, fontForText };
}
