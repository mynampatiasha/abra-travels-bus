import { Metadata } from 'next';
import { LegalView } from '../../views/legal-view';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

export const revalidate = 900;

export const metadata: Metadata = buildPageMetadata({
  title: 'Grievance Officer',
  description: 'Designated Grievance Officer contact details and dispute resolution process under IT Rules 2021.',
  path: '/grievance',
  locale: 'en',
});

export default function GrievancePage() {
  return <LegalView pageKey="grievance" locale="en" />;
}
