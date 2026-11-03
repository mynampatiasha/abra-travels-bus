import { Metadata } from 'next';
import { LegalView } from '../../views/legal-view';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

export const revalidate = 900;

export const metadata: Metadata = buildPageMetadata({
  title: 'Privacy Policy',
  description: 'Understand how Abra Travels collects, uses, and safeguards passenger and account data.',
  path: '/privacy',
  locale: 'en',
});

export default function PrivacyPage() {
  return <LegalView pageKey="privacy" locale="en" />;
}
