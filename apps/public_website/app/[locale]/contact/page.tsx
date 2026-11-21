import { Metadata } from 'next';
import { ContactView } from '../../../views/contact-view';
import { getPublicApiClient } from '../../../lib/abra-public-api-client';
import { LOCALES } from '../../../lib/i18n';
import { buildPageMetadata } from '../../../lib/seo-metadata-builder';

export function generateStaticParams() {
  return LOCALES.filter((l) => l !== 'en').map((locale) => ({ locale }));
}

interface PageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const params = await props.params;
  return buildPageMetadata({
    title: 'Contact Us',
    description:
      'Contact Abra Travels customer support, safety desk, and corporate office. We usually respond within a few hours.',
    path: '/contact',
    locale: params.locale,
  });
}

export default async function LocalizedContactPage() {
  const api = getPublicApiClient();
  const contactInfo = await api.contact();
  return <ContactView contactInfo={contactInfo} />;
}
