import { Metadata } from 'next';
import { GuidesListView } from '../../views/guides-list-view';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

export const revalidate = 900;

export const metadata: Metadata = buildPageMetadata({
  title: 'Travel Guides & Pilgrimage Routes',
  description:
    'Comprehensive bus travel guides, pilgrimage routes, highway tips, and weekend getaways across South India.',
  path: '/guides',
  locale: 'en',
});

export default function GuidesPage() {
  return <GuidesListView locale="en" />;
}
