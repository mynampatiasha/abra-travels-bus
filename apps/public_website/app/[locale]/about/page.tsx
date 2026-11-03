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
    title: 'About Us',
    description: 'Learn about Abra Travels, our verified bus carrier network, and our commitment to comfortable, safe intercity travel.',
    path: '/about',
    locale: params.locale,
  });
}

export default function LocalizedAboutPage({ params }: PageProps) {
  return <LegalView pageKey="about" locale={params.locale} />;
}
