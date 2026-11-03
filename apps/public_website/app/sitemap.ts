import { MetadataRoute } from 'next';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { LOCALES } from '../lib/i18n';

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://abratravels.in';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const api = getPublicApiClient();
  const [routes, cities, guides] = await Promise.all([
    api.popularRoutes(),
    api.cities(),
    api.guides(),
  ]);

  const staticPaths = [
    '',
    '/routes',
    '/guides',
    '/offers',
    '/help',
    '/contact',
    '/partner',
    '/terms',
    '/privacy',
    '/refund',
    '/grievance',
    '/about',
    '/track',
  ];

  const operators = ['kaveri-express', 'godavari-lines', 'deccan-voyager', 'nilgiri-travels', 'sahyadri-coaches'];

  const allPaths: string[] = [
    ...staticPaths,
    ...routes.map((r) => `/bus-tickets/${r.slug}`),
    ...cities.map((c) => `/bus-tickets/from-${c.slug}`),
    ...operators.map((op) => `/operators/${op}`),
    ...guides.map((g) => `/guides/${g.slug}`),
  ];

  const entries: MetadataRoute.Sitemap = [];

  for (const path of allPaths) {
    // English default
    entries.push({
      url: `${BASE_URL}${path}`,
      lastModified: new Date(),
      changeFrequency: path === '' ? 'daily' : 'weekly',
      priority: path === '' ? 1.0 : path.startsWith('/bus-tickets') ? 0.8 : 0.6,
    });

    // Localized paths
    for (const locale of LOCALES.filter((l) => l !== 'en')) {
      entries.push({
        url: `${BASE_URL}/${locale}${path}`,
        lastModified: new Date(),
        changeFrequency: 'weekly',
        priority: path === '' ? 0.9 : 0.7,
      });
    }
  }

  return entries;
}
