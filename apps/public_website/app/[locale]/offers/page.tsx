import { Metadata } from 'next';
import { OffersView } from '../../../views/offers-view';
import { getPublicApiClient } from '../../../lib/abra-public-api-client';
import { LOCALES } from '../../../lib/i18n';
import { buildPageMetadata } from '../../../lib/seo-metadata-builder';

export const revalidate = 900;

export function generateStaticParams() {
  return LOCALES.filter((l) => l !== 'en').map((locale) => ({ locale }));
}

interface PageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const params = await props.params;
  return buildPageMetadata({
    title: 'Bus Ticket Offers & Coupons',
    description:
      'Save on intercity bus travel with exclusive Abra Travels promo codes, return journey discounts, and weekend offers.',
    path: '/offers',
    locale: params.locale,
  });
}

export default async function LocalizedOffersPage(props: PageProps) {
  const params = await props.params;
  const api = getPublicApiClient();
  const offers = await api.offers();
  return <OffersView offers={offers} locale={params.locale} />;
}
