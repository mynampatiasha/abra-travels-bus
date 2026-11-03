import { Metadata } from 'next';
import { LegalView } from '../../views/legal-view';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

export const revalidate = 900;

export const metadata: Metadata = buildPageMetadata({
  title: 'Cancellation & Refund Policy',
  description: 'Detailed policy on bus ticket cancellation slabs, refund calculations, and bank processing timelines.',
  path: '/refund',
  locale: 'en',
});

export default function RefundPage() {
  return <LegalView pageKey="refund" locale="en" />;
}
