import Link from 'next/link';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { Icon } from '../components/icon';
import { StructuredDataScript } from '../components/structured-data-script';
import { buildBreadcrumbJsonLd } from '../lib/seo-metadata-builder';

interface RoutesListViewProps {
  locale?: string;
}

export async function RoutesListView({ locale = 'en' }: RoutesListViewProps) {
  const api = getPublicApiClient();
  const routes = await api.popularRoutes();

  const getLocalizedHref = (path: string) => {
    if (!locale || locale === 'en') return path;
    return `/${locale}${path}`;
  };

  const breadcrumbsJsonLd = buildBreadcrumbJsonLd([
    { name: 'Home', item: getLocalizedHref('/') },
    { name: 'Bus Routes', item: getLocalizedHref('/routes') },
  ]);

  return (
    <>
      <StructuredDataScript data={breadcrumbsJsonLd} />

      <section>
        <div className="w">
          <div className="crumb">
            <Link href={getLocalizedHref('/')}>Home</Link> / Bus Routes
          </div>

          <h2>Bus routes</h2>
          <p className="lead">Every route served by verified Abra operators.</p>

          <div className="g3">
            {routes.map((r) => (
              <Link
                key={r.slug}
                href={getLocalizedHref(`/bus-tickets/${r.slug}`)}
                className="rt"
              >
                <Icon name="pin" size={20} />
                <span className="grow">
                  <b>{r.name.replace(' to ', ' → ')}</b>
                  <div className="sm m">
                    {[r.distanceKm !== null ? `${r.distanceKm} km` : '', r.durationHours !== null ? `${r.durationHours} h` : '', r.minFarePaise !== null ? `from ₹${(r.minFarePaise / 100).toFixed(0)}` : `${r.busesThisWeek} buses this week`].filter(Boolean).join(' · ')}
                  </div>
                </span>
                <Icon name="chevR" size={16} />
              </Link>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
