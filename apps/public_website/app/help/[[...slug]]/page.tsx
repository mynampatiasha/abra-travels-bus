import { Metadata } from 'next';
import { HelpView } from '../../../views/help-view';
import { buildPageMetadata } from '../../../lib/seo-metadata-builder';

export const revalidate = 900;

export const metadata: Metadata = buildPageMetadata({
  title: 'Help Centre & FAQs',
  description:
    'Find quick answers regarding bus bookings, cancellations, refund timelines, payment security, and live tracking on Abra Travels.',
  path: '/help',
  locale: 'en',
});

export default function HelpPage() {
  return <HelpView locale="en" />;
}
