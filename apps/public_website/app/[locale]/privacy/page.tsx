import { Metadata } from 'next';
import { LegalView } from '../../../views/legal-view';
import { LOCALES } from '../../../lib/i18n';
import { buildPageMetadata } from '../../../lib/seo-metadata-builder';

export const revalidate = 900;

export function generateStaticParams() {
  return LOCALES.filter((l) => l !== 'en').map((locale) => ({ locale }));
}

interface PageProps {
  params: { locale: string };
}

export function generateMetadata({ params }: PageProps): Metadata {
  return buildPageMetadata({
    title: 'Privacy Policy',
    description: 'Understand how Abra Travels collects, uses, and safeguards passenger and account data.',
    path: '/privacy',
    locale: params.locale,
  });
}

export default function LocalizedPrivacyPage({ params }: PageProps) {
  return <LegalView pageKey="privacy" locale={params.locale} />;
}
