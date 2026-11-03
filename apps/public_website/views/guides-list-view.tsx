import Link from 'next/link';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { Icon } from '../components/icon';
import { StructuredDataScript } from '../components/structured-data-script';
import { buildBreadcrumbJsonLd } from '../lib/seo-metadata-builder';

interface GuidesListViewProps {
  locale?: string;
}

export async function GuidesListView({ locale = 'en' }: GuidesListViewProps) {
  const api = getPublicApiClient();
  const guides = await api.guides();

  const getLocalizedHref = (path: string) => {
    if (!locale || locale === 'en') return path;
    return `/${locale}${path}`;
  };

  const breadcrumbsJsonLd = buildBreadcrumbJsonLd([
    { name: 'Home', item: getLocalizedHref('/') },
    { name: 'Travel Guides', item: getLocalizedHref('/guides') },
  ]);

  const categoryLabel = (cat: string) => {
    switch (cat) {
      case 'pilgrimage':
        return 'Pilgrimage';
      case 'commute':
        return 'Daily Commute';
      case 'weekend-getaway':
        return 'Weekend Getaway';
      default:
        return 'Travel Guide';
    }
  };

  return (
    <>
      <StructuredDataScript data={breadcrumbsJsonLd} />

      <section>
        <div className="w">
          <div className="crumb">
            <Link href={getLocalizedHref('/')}>Home</Link> / Travel Guides
          </div>

          <h2>Travel guides & tips</h2>
          <p className="lead">
            Curated highway guides, temple pilgrimage tips, and interstate bus travel recommendations across South India.
          </p>

          <div className="g3" style={{ marginTop: '24px' }}>
            {guides.map((g) => (
              <article key={g.id} className="card" style={{ padding: '24px', display: 'flex', flexDirection: 'column' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                  <span
                    style={{
                      background: 'var(--sky-container, #DDF3FC)',
                      color: 'var(--deep-blue, #0B4EA2)',
                      fontSize: '12px',
                      fontWeight: 600,
                      padding: '3px 8px',
                      borderRadius: '4px',
                    }}
                  >
                    {categoryLabel(g.category)}
                  </span>
                  <span className="sm m">{g.readingTimeMinutes} min read</span>
                </div>

                <h3 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '8px', lineHeight: 1.3 }}>
                  <Link href={getLocalizedHref(`/guides/${g.slug}`)} style={{ color: 'inherit', textDecoration: 'none' }}>
                    {g.title}
                  </Link>
                </h3>

                <p className="sm m" style={{ flexGrow: 1, marginBottom: '16px', lineHeight: 1.5 }}>
                  {g.summary}
                </p>

                <div style={{ paddingTop: '12px', borderTop: '1px solid var(--border, #E4E8EC)' }}>
                  <Link
                    href={getLocalizedHref(`/guides/${g.slug}`)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      color: 'var(--blue, #1677C8)',
                      fontWeight: 600,
                      fontSize: '14px',
                    }}
                  >
                    Read guide <Icon name="chevR" size={14} />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
