import { Metadata } from 'next';
import { RoutesListView } from '../../../views/routes-list-view';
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
    title: 'Bus Routes Across South India',
    description:
      'Explore every intercity bus route operated by verified Abra Travels carriers. Compare travel times, distances, and lowest fares.',
    path: '/routes',
    locale: params.locale,
  });
}

export default async function LocalizedRoutesPage(props: PageProps) {
  const params = await props.params;
  return <RoutesListView locale={params.locale} />;
}
