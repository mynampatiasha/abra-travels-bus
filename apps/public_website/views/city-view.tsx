import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { Icon } from '../components/icon';
import { PopularRouteGrid } from '../components/popular-route-grid';
import { StructuredDataScript } from '../components/structured-data-script';
import { buildBreadcrumbJsonLd } from '../lib/seo-metadata-builder';

interface CityViewProps {
  citySlug: string;
  locale?: string;
}

export async function CityView({ citySlug, locale = 'en' }: CityViewProps) {
  const api = getPublicApiClient();
  const data = await api.cityPage(citySlug);

  if (!data) {
    notFound();
  }

  const getLocalizedHref = (path: string) => {
    if (!locale || locale === 'en') return path;
    return `/${locale}${path}`;
  };

  const breadcrumbsJsonLd = buildBreadcrumbJsonLd([
    { name: 'Home', item: getLocalizedHref('/') },
    { name: 'Routes', item: getLocalizedHref('/routes') },
    { name: `From ${data.city.name}`, item: getLocalizedHref(`/bus-tickets/from-${data.city.slug}`) },
  ]);

  return (
    <>
      <StructuredDataScript data={breadcrumbsJsonLd} />

      <section>
        <div className="w">
          <div className="crumb">
            <Link href={getLocalizedHref('/')}>Home</Link> /{' '}
            <Link href={getLocalizedHref('/routes')}>Routes</Link> /{' '}
            Buses from {data.city.name}
          </div>

          <h2>Bus tickets from {data.city.name}</h2>
          <p className="lead">
            Explore popular intercity bus routes, boarding terminals, and verified operators from {data.city.name}, {data.city.state}.
          </p>

          <h3 style={{ margin: '24px 0 14px' }}>Popular routes from {data.city.name}</h3>
          {data.popularRoutesFromCity.length > 0 ? (
            <PopularRouteGrid routes={data.popularRoutesFromCity} locale={locale} />
          ) : (
            <div className="c">
              <p className="m">Daily bus routes from {data.city.name} will be added shortly.</p>
            </div>
          )}

          {data.boardingPoints.length > 0 && (
            <>
            <h3 style={{ margin: '36px 0 14px' }}>Major boarding points in {data.city.name}</h3>
            <div className="g3">
              {data.boardingPoints.map((bp) => (
                <div key={bp.id} className="c">
                  <div className="row">
                    <Icon name="pin" size={18} className="m" />
                    <b>{bp.name}</b>
                  </div>
                  <p className="sm m" style={{ marginTop: '6px' }}>
                    {bp.address}
                  </p>
                </div>
              ))}
            </div>
            </>
          )}
        </div>
      </section>
    </>
  );
}
