import { Metadata } from 'next';
import { HomeView } from '../views/home-view';
import { buildPageMetadata } from '../lib/seo-metadata-builder';

export const revalidate = 900;

export const metadata: Metadata = buildPageMetadata({
  title: 'Book bus tickets the easy way',
  description:
    'Book bus tickets between cities in South India. Compare verified operators, timings and fares, and track your bus live.',
  path: '/',
  locale: 'en',
});

export default function HomePage() {
  return <HomeView locale="en" />;
}
