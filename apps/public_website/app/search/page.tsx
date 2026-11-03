import { Metadata } from 'next';
import { SearchView } from '../../views/search-view';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

interface PageProps {
  searchParams: { from?: string; to?: string; date?: string };
}

export function generateMetadata({ searchParams }: PageProps): Metadata {
  const from = searchParams.from || 'Origin';
  const to = searchParams.to || 'Destination';

  return buildPageMetadata({
    title: `${from} to ${to} bus search`,
    description: `Search bus tickets between ${from} and ${to}. Compare operators, timings, and fares with live booking handover.`,
    path: '/search',
    locale: 'en',
  });
}

export default function SearchPage({ searchParams }: PageProps) {
  return (
    <SearchView
      from={searchParams.from}
      to={searchParams.to}
      date={searchParams.date}
      locale="en"
    />
  );
}
