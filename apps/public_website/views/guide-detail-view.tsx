import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { Icon } from '../components/icon';
import { StructuredDataScript } from '../components/structured-data-script';
import { PlainTextBody } from '../components/plain-text-body';
import { buildBreadcrumbJsonLd } from '../lib/seo-metadata-builder';

interface GuideDetailViewProps {
  slug: string;
  locale?: string;
}

export async function GuideDetailView({ slug, locale = 'en' }: GuideDetailViewProps) {
  const api = getPublicApiClient();
  const guide = await api.guide(slug);

  if (!guide) {
    notFound();
  }

  const getLocalizedHref = (path: string) => {
    if (!locale || locale === 'en') return path;
    return `/${locale}${path}`;
  };

  const breadcrumbsJsonLd = buildBreadcrumbJsonLd([
    { name: 'Home', item: getLocalizedHref('/') },
    { name: 'Travel Guides', item: getLocalizedHref('/guides') },
    { name: guide.title, item: getLocalizedHref(`/guides/${guide.slug}`) },
  ]);

  const articleJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: guide.title,
    description: guide.summary,
    datePublished: guide.publishedAt,
    author: {
      '@type': 'Person',
      name: guide.author,
    },
    publisher: {
      '@type': 'Organization',
      name: 'Abra Travels',
      url: process.env.NEXT_PUBLIC_SITE_URL || 'https://abratravels.in',
    },
  };

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    } catch {
      return 'October 2026';
    }
  };

  return (
    <>
      <StructuredDataScript data={breadcrumbsJsonLd} />
      <StructuredDataScript data={articleJsonLd} />

      <section>
        <div className="w legal" style={{ maxWidth: '820px' }}>
          <div className="crumb">
            <Link href={getLocalizedHref('/')}>Home</Link> /{' '}
            <Link href={getLocalizedHref('/guides')}>Travel Guides</Link> / {guide.title}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
            <span
              style={{
                background: 'var(--sky-container, #DDF3FC)',
                color: 'var(--deep-blue, #0B4EA2)',
                fontSize: '12px',
                fontWeight: 600,
                padding: '3px 8px',
                borderRadius: '4px',
                textTransform: 'capitalize',
              }}
            >
              {guide.category.replace('-', ' ')}
            </span>
            <span className="sm m">{guide.readingTimeMinutes} min read</span>
          </div>

          <h1 style={{ fontSize: '28px', fontWeight: 800, lineHeight: 1.25, marginBottom: '8px' }}>
            {guide.title}
          </h1>

          <p className="lead" style={{ marginBottom: '16px', color: 'var(--text-secondary, #4A5B70)' }}>
            {guide.subtitle}
          </p>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '16px',
              paddingBottom: '16px',
              marginBottom: '24px',
              borderBottom: '1px solid var(--border, #E4E8EC)',
              fontSize: '13px',
              color: 'var(--text-secondary, #4A5B70)',
            }}
          >
            <span>By <strong>{guide.author}</strong></span>
            <span>·</span>
            <span>Published on {formatDate(guide.publishedAt)}</span>
          </div>

          <PlainTextBody
            content={guide.content}
            className="guide-body"
          />

          {guide.relatedRouteSlugs && guide.relatedRouteSlugs.length > 0 && (
            <div
              className="card"
              style={{
                marginTop: '40px',
                padding: '24px',
                background: 'var(--light-blue, #E8F6FD)',
                borderRadius: '12px',
                border: '1px solid var(--sky-container, #DDF3FC)',
              }}
            >
              <h3 style={{ fontSize: '18px', fontWeight: 700, marginBottom: '8px', color: 'var(--navy, #12304A)' }}>
                Related Bus Routes
              </h3>
              <p className="sm m" style={{ marginBottom: '16px' }}>
                Book tickets with verified operators and live seat selection for this journey.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                {guide.relatedRouteSlugs.map((routeSlug) => {
                  const formattedName = routeSlug
                    .split('-to-')
                    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
                    .join(' → ');
                  return (
                    <Link
                      key={routeSlug}
                      href={getLocalizedHref(`/bus-tickets/${routeSlug}`)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        background: '#FFFFFF',
                        border: '1px solid var(--border, #D5DBE1)',
                        padding: '8px 14px',
                        borderRadius: '8px',
                        fontSize: '13px',
                        fontWeight: 600,
                        color: 'var(--blue, #1677C8)',
                        textDecoration: 'none',
                      }}
                    >
                      <Icon name="pin" size={14} />
                      {formattedName} buses
                      <Icon name="chevR" size={12} />
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
