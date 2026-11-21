import { Metadata } from 'next';
import { OffersView } from '../../views/offers-view';
import { getPublicApiClient } from '../../lib/abra-public-api-client';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

export const revalidate = 900;

export const metadata: Metadata = buildPageMetadata({
  title: 'Bus Ticket Offers & Coupons',
  description:
    'Save on intercity bus travel with exclusive Abra Travels promo codes, return journey discounts, and weekend offers.',
  path: '/offers',
  locale: 'en',
});

export default async function OffersPage() {
  const api = getPublicApiClient();
  const offers = await api.offers();
  return <OffersView offers={offers} />;
}
