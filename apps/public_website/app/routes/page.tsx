import { Metadata } from 'next';
import { RoutesListView } from '../../views/routes-list-view';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

export const revalidate = 900;

export const metadata: Metadata = buildPageMetadata({
  title: 'Bus Routes Across South India',
  description:
    'Explore every intercity bus route operated by verified Abra Travels carriers. Compare travel times, distances, and lowest fares.',
  path: '/routes',
  locale: 'en',
});

export default function RoutesPage() {
  return <RoutesListView locale="en" />;
}
