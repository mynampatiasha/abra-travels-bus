import { Metadata } from 'next';
import { SearchView } from '../../../views/search-view';
import { buildPageMetadata } from '../../../lib/seo-metadata-builder';

interface PageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ from?: string; to?: string; date?: string }>;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const from = searchParams.from || 'Origin';
  const to = searchParams.to || 'Destination';

  return buildPageMetadata({
    title: `${from} to ${to} bus search`,
    description: `Search bus tickets between ${from} and ${to}. Compare operators, timings, and fares with live booking handover.`,
    path: '/search',
    locale: params.locale,
  });
}

export default async function LocalizedSearchPage(props: PageProps) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  return (
    <SearchView
      from={searchParams.from}
      to={searchParams.to}
      date={searchParams.date}
      locale={params.locale}
    />
  );
}
