import { Metadata } from 'next';
import { TrackView } from '../../../views/track-view';
import { LOCALES } from '../../../lib/i18n';
import { buildPageMetadata } from '../../../lib/seo-metadata-builder';

export function generateStaticParams() {
  return LOCALES.filter((l) => l !== 'en').map((locale) => ({ locale }));
}

interface PageProps {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ pnr?: string }>;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const params = await props.params;
  return buildPageMetadata({
    title: 'Track Your Bus Live',
    description: 'Enter your booking PNR to see real-time bus location, driver progress, and estimated arrival time.',
    path: '/track',
    locale: params.locale,
  });
}

export default async function LocalizedTrackPage(props: PageProps) {
  const searchParams = await props.searchParams;
  return <TrackView initialPnr={searchParams.pnr || ''} />;
}
