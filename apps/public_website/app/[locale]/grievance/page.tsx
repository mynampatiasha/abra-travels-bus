import { Metadata } from 'next';
import { LegalView } from '../../../views/legal-view';
import { LOCALES } from '../../../lib/i18n';
import { buildPageMetadata } from '../../../lib/seo-metadata-builder';

export const revalidate = 900;

export function generateStaticParams() {
  return LOCALES.filter((l) => l !== 'en').map((locale) => ({ locale }));
}

interface PageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const params = await props.params;
  return buildPageMetadata({
    title: 'Grievance Officer',
    description: 'Designated Grievance Officer contact details and dispute resolution process under IT Rules 2021.',
    path: '/grievance',
    locale: params.locale,
  });
}

export default async function LocalizedGrievancePage(props: PageProps) {
  const params = await props.params;
  return <LegalView pageKey="grievance" locale={params.locale} />;
}
