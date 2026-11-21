import { Metadata } from 'next';
import { RouteView } from '../../../views/route-view';
import { CityView } from '../../../views/city-view';
import { getPublicApiClient } from '../../../lib/abra-public-api-client';
import { buildPageMetadata } from '../../../lib/seo-metadata-builder';

export const revalidate = 900;

export async function generateStaticParams() {
  const api = getPublicApiClient();
  const [routes, cities] = await Promise.all([api.popularRoutes(), api.cities()]);

  const routeParams = routes.map((r) => ({ routeSlug: r.slug }));
  const cityParams = cities.map((c) => ({ routeSlug: `from-${c.slug}` }));

  return [...routeParams, ...cityParams];
}

interface PageProps {
  params: Promise<{ routeSlug: string }>;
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
      locale: 'en',
    });
  }

  const parts = slug.split('-to-');
  const from = (parts[0] || '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const to = (parts[1] || '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  return buildPageMetadata({
    title: `${from} to ${to} bus tickets`,
    description: `Book ${from} to ${to} bus tickets online. Compare verified operators, schedules, and fares from top carriers with live GPS bus tracking.`,
    path: `/bus-tickets/${slug}`,
    locale: 'en',
  });
}

export default async function BusTicketsPage(props: PageProps) {
  const params = await props.params;
  const slug = params.routeSlug || '';

  if (slug.startsWith('from-')) {
    const citySlug = slug.slice(5);
    return <CityView citySlug={citySlug} locale="en" />;
  }

  const parts = slug.split('-to-');
  const fromSlug = parts[0] || '';
  const toSlug = parts[1] || '';

  return <RouteView fromSlug={fromSlug} toSlug={toSlug} locale="en" />;
}
