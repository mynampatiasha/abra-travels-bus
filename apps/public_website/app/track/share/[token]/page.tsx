import { Metadata } from 'next';
import { SharedJourneyView } from '../../../../views/shared-journey-view';
import { buildPageMetadata } from '../../../../lib/seo-metadata-builder';

interface PageProps {
  params: { token: string };
}

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title: 'Live Journey Share',
    description: 'Track a shared bus journey live with real-time location updates on Abra Travels.',
    path: '/track',
    locale: 'en',
  });
}

export default function SharedJourneyPage({ params }: PageProps) {
  return <SharedJourneyView token={params.token} />;
}
