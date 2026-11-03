import { Metadata } from 'next';
import { GuidesListView } from '../../../views/guides-list-view';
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
    title: 'Travel Guides & Pilgrimage Routes',
    description:
      'Comprehensive bus travel guides, pilgrimage routes, highway tips, and weekend getaways across South India.',
    path: '/guides',
    locale: params.locale,
  });
}

export default function LocalizedGuidesPage({ params }: PageProps) {
  return <GuidesListView locale={params.locale} />;
}
