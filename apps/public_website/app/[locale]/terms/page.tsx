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
    title: 'Terms & Conditions',
    description: 'Terms and conditions governing bus ticket booking and platform use on Abra Travels.',
    path: '/terms',
    locale: params.locale,
  });
}

export default function LocalizedTermsPage({ params }: PageProps) {
  return <LegalView pageKey="terms" locale={params.locale} />;
}
