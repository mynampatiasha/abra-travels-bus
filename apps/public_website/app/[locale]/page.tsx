import { Metadata } from 'next';
import { HomeView } from '../../views/home-view';
import { LOCALES, Locale } from '../../lib/i18n';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

export const revalidate = 900;

export function generateStaticParams() {
  return LOCALES.filter((l) => l !== 'en').map((locale) => ({ locale }));
}

interface PageProps {
  params: { locale: string };
}

export function generateMetadata({ params }: PageProps): Metadata {
  return buildPageMetadata({
    title: 'Book bus tickets the easy way',
    description:
      'Book bus tickets between cities in South India. Compare verified operators, timings and fares, and track your bus live.',
    path: '/',
    locale: params.locale,
  });
}

export default function LocalizedHomePage({ params }: PageProps) {
  return <HomeView locale={params.locale} />;
}
