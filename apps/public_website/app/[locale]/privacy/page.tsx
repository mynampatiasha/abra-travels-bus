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
    title: 'Privacy Policy',
    description: 'Understand how Abra Travels collects, uses, and safeguards passenger and account data.',
    path: '/privacy',
    locale: params.locale,
  });
}

export default async function LocalizedPrivacyPage(props: PageProps) {
  const params = await props.params;
  return <LegalView pageKey="privacy" locale={params.locale} />;
}
