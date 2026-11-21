import { Metadata } from 'next';
import { TrackView } from '../../views/track-view';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

export const metadata: Metadata = buildPageMetadata({
  title: 'Track Your Bus Live',
  description: 'Enter your booking PNR to see real-time bus location, driver progress, and estimated arrival time.',
  path: '/track',
  locale: 'en',
});

interface PageProps {
  searchParams: Promise<{ pnr?: string }>;
}

export default async function TrackPage(props: PageProps) {
  const searchParams = await props.searchParams;
  return <TrackView initialPnr={searchParams.pnr || ''} />;
}
