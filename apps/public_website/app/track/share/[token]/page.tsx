import { Metadata } from 'next';
import { SharedJourneyView } from '../../../../views/shared-journey-view';
import { buildPageMetadata } from '../../../../lib/seo-metadata-builder';

interface PageProps {
  params: Promise<{ token: string }>;
}

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title: 'Live Journey Share',
    description: 'Track a shared bus journey live with real-time location updates on Abra Travels.',
    path: '/track',
    locale: 'en',
  });
}

export default async function SharedJourneyPage(props: PageProps) {
  const params = await props.params;
  return <SharedJourneyView token={params.token} />;
}
