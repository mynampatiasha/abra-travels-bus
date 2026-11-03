import { Metadata } from 'next';
import { LegalView } from '../../views/legal-view';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

export const revalidate = 900;

export const metadata: Metadata = buildPageMetadata({
  title: 'About Us',
  description: 'Learn about Abra Travels, our verified bus carrier network, and our commitment to comfortable, safe intercity travel.',
  path: '/about',
  locale: 'en',
});

export default function AboutPage() {
  return <LegalView pageKey="about" locale="en" />;
}
