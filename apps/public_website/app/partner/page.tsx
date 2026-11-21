import { Metadata } from 'next';
import { PartnerView } from '../../views/partner-view';
import { getPublicApiClient } from '../../lib/abra-public-api-client';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

export const metadata: Metadata = buildPageMetadata({
  title: 'Partner With Us',
  description:
    'List your bus fleet on Abra Travels. Reach thousands of daily travellers with fast onboarding, weekly payouts, and free operational management tools.',
  path: '/partner',
  locale: 'en',
});

export default async function PartnerPage() {
  const api = getPublicApiClient();
  const cities = await api.cities();
  return <PartnerView cities={cities} />;
}
