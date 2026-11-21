import { Metadata } from 'next';
import { SearchView } from '../../../views/search-view';
import { buildPageMetadata } from '../../../lib/seo-metadata-builder';

interface PageProps {
  params: { locale: string };
  searchParams: { from?: string; to?: string; date?: string };
}

export function generateMetadata({ params, searchParams }: PageProps): Metadata {
  const from = searchParams.from || 'Origin';
  const to = searchParams.to || 'Destination';

  return buildPageMetadata({
    title: `${from} to ${to} bus search`,
    description: `Search bus tickets between ${from} and ${to}. Compare operators, timings, and fares with live booking handover.`,
    path: '/search',
    locale: params.locale,
  });
}

export default function LocalizedSearchPage({ params, searchParams }: PageProps) {
  return (
    <SearchView
      from={searchParams.from}
      to={searchParams.to}
      date={searchParams.date}
      locale={params.locale}
    />
  );
}
