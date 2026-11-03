import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { Icon } from '../components/icon';
import { StructuredDataScript } from '../components/structured-data-script';
import { buildBreadcrumbJsonLd } from '../lib/seo-metadata-builder';
import { getBookingAppBaseUrl } from '../lib/booking-app-links';

interface OperatorViewProps {
  slug: string;
  locale?: string;
}

export async function OperatorView({ slug, locale = 'en' }: OperatorViewProps) {
  const api = getPublicApiClient();
  const op = await api.operatorPage(slug);

  if (!op) {
    notFound();
  }

  const getLocalizedHref = (path: string) => {
    if (!locale || locale === 'en') return path;
    return `/${locale}${path}`;
  };

  const breadcrumbsJsonLd = buildBreadcrumbJsonLd([
    { name: 'Home', item: getLocalizedHref('/') },
    { name: 'Operators', item: getLocalizedHref('/routes') },
    { name: op.name, item: getLocalizedHref(`/operators/${op.slug}`) },
  ]);

  return (
    <>
      <StructuredDataScript data={breadcrumbsJsonLd} />

      <section>
        <div className="w">
          <div className="crumb">
            <Link href={getLocalizedHref('/')}>Home</Link> /{' '}
            <Link href={getLocalizedHref('/routes')}>Operators</Link> /{' '}
            {op.name}
          </div>

          <div className="row bt rw" style={{ marginBottom: '16px' }}>
            <div>
              <div className="row" style={{ gap: '10px' }}>
                <h2>{op.name}</h2>
                <span className="st g">Verified Partner</span>
              </div>
              <p className="lead" style={{ marginTop: '4px', marginBottom: 0 }}>
                ★ {op.rating} ({op.reviewCount} customer reviews) · {op.fleetSize} buses · {op.routesServed} active routes
              </p>
            </div>

            <a
              href={`${getBookingAppBaseUrl()}#operator=${op.id}`}
              className="cta"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="bus" size={18} /> Book with {op.name}
            </a>
          </div>

          <div className="c" style={{ marginTop: '20px' }}>
            <h3 style={{ marginBottom: '8px' }}>About {op.name}</h3>
            <p style={{ lineHeight: 1.6 }}>{op.description}</p>
          </div>

          <h3 style={{ margin: '28px 0 12px' }}>Fleet amenities & safety features</h3>
          <div className="g4">
            {op.amenities.map((am, idx) => (
              <div key={idx} className="c row">
                <Icon name="check" size={18} className="m" />
                <span style={{ fontWeight: 600 }}>{am}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
