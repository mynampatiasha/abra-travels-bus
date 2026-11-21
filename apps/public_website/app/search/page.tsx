import { Metadata } from 'next';
import { SearchView } from '../../views/search-view';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

interface PageProps {
  searchParams: Promise<{ from?: string; to?: string; date?: string }>;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const searchParams = await props.searchParams;
  const from = searchParams.from || 'Origin';
  const to = searchParams.to || 'Destination';

  return buildPageMetadata({
    title: `${from} to ${to} bus search`,
    description: `Search bus tickets between ${from} and ${to}. Compare operators, timings, and fares with live booking handover.`,
    path: '/search',
    locale: 'en',
  });
}

export default async function SearchPage(props: PageProps) {
  const searchParams = await props.searchParams;
  return (
    <SearchView
      from={searchParams.from}
      to={searchParams.to}
      date={searchParams.date}
      locale="en"
    />
  );
}
