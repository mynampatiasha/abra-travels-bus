import { Metadata } from 'next';
import { PartnerView } from '../../../views/partner-view';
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
    title: 'Partner With Us',
    description:
      'List your bus fleet on Abra Travels. Reach thousands of daily travellers with fast onboarding, weekly payouts, and free operational management tools.',
    path: '/partner',
    locale: params.locale,
  });
}

export default async function LocalizedPartnerPage() {
  const api = getPublicApiClient();
  const cities = await api.cities();
  return <PartnerView cities={cities} />;
}
