import { Metadata } from 'next';
import { LegalView } from '../../views/legal-view';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

export const revalidate = 900;

export const metadata: Metadata = buildPageMetadata({
  title: 'Terms & Conditions',
  description: 'Terms and conditions governing bus ticket booking and platform use on Abra Travels.',
  path: '/terms',
  locale: 'en',
});

export default function TermsPage() {
  return <LegalView pageKey="terms" locale="en" />;
}
