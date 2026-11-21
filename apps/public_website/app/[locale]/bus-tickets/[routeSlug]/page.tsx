import { Metadata } from 'next';
import { RouteView } from '../../../../views/route-view';
import { CityView } from '../../../../views/city-view';
import { getPublicApiClient } from '../../../../lib/abra-public-api-client';
import { LOCALES } from '../../../../lib/i18n';
import { buildPageMetadata } from '../../../../lib/seo-metadata-builder';

export const revalidate = 900;

export async function generateStaticParams() {
  const api = getPublicApiClient();
  const [routes, cities] = await Promise.all([api.popularRoutes(), api.cities()]);

  const routeSlugs = routes.map((r) => r.slug);
  const citySlugs = cities.map((c) => `from-${c.slug}`);
  const allSlugs = [...routeSlugs, ...citySlugs];

  const params: { locale: string; routeSlug: string }[] = [];
  for (const loc of LOCALES.filter((l) => l !== 'en')) {
    for (const slug of allSlugs) {
      params.push({ locale: loc, routeSlug: slug });
    }
  }
  return params;
}

interface PageProps {
  params: Promise<{ locale: string; routeSlug: string }>;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const params = await props.params;
  const slug = params.routeSlug || '';

  if (slug.startsWith('from-')) {
    const citySlug = slug.slice(5);
    const cityName = citySlug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

    return buildPageMetadata({
      title: `Bus tickets from ${cityName}`,
      description: `Book bus tickets from ${cityName} to major destinations across South India. Check timetables, boarding stops, and operator ratings.`,
      path: `/bus-tickets/${slug}`,
      locale: params.locale,
    });
  }

  const parts = slug.split('-to-');
  const from = (parts[0] || '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const to = (parts[1] || '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  return buildPageMetadata({
    title: `${from} to ${to} bus tickets`,
    description: `Book ${from} to ${to} bus tickets online. Compare verified operators, schedules, and fares from top carriers with live GPS bus tracking.`,
    path: `/bus-tickets/${slug}`,
    locale: params.locale,
  });
}

export default async function LocalizedBusTicketsPage(props: PageProps) {
  const params = await props.params;
  const slug = params.routeSlug || '';

  if (slug.startsWith('from-')) {
    const citySlug = slug.slice(5);
    return <CityView citySlug={citySlug} locale={params.locale} />;
  }

  const parts = slug.split('-to-');
  const fromSlug = parts[0] || '';
  const toSlug = parts[1] || '';

  return <RouteView fromSlug={fromSlug} toSlug={toSlug} locale={params.locale} />;
}
