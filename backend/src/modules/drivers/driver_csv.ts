import { cellText } from '../catalogue-shared/catalogue_export_manage.service';

/** A quoted CSV cell; text a spreadsheet would run as a formula (a name typed as =HYPERLINK(...)) is made safe. */
export const csvQuote = (value: string | null | undefined): string =>
  `"${cellText(value ?? '').replace(/"/g, '""')}"`;
