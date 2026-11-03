import { Metadata } from 'next';
import { ContactView } from '../../views/contact-view';
import { getPublicApiClient } from '../../lib/abra-public-api-client';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

export const metadata: Metadata = buildPageMetadata({
  title: 'Contact Us',
  description:
    'Contact Abra Travels customer support, safety desk, and corporate office. We usually respond within a few hours.',
  path: '/contact',
  locale: 'en',
});

export default async function ContactPage() {
  const api = getPublicApiClient();
  const contactInfo = await api.contact();
  return <ContactView contactInfo={contactInfo} />;
}
