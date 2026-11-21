import { Metadata } from 'next';
import { GuidesListView } from '../../../views/guides-list-view';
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
    title: 'Travel Guides & Pilgrimage Routes',
    description:
      'Comprehensive bus travel guides, pilgrimage routes, highway tips, and weekend getaways across South India.',
    path: '/guides',
    locale: params.locale,
  });
}

export default async function LocalizedGuidesPage(props: PageProps) {
  const params = await props.params;
  return <GuidesListView locale={params.locale} />;
}
