import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { StructuredDataScript } from '../components/structured-data-script';
import { PlainTextBody } from '../components/plain-text-body';
import { buildBreadcrumbJsonLd } from '../lib/seo-metadata-builder';

interface LegalViewProps {
  pageKey: 'terms' | 'privacy' | 'refund' | 'grievance' | 'about';
  locale?: string;
}

export async function LegalView({ pageKey, locale = 'en' }: LegalViewProps) {
  const api = getPublicApiClient();
  const page = await api.contentPage(pageKey);

  if (!page) {
    notFound();
  }

  const getLocalizedHref = (path: string) => {
    if (!locale || locale === 'en') return path;
    return `/${locale}${path}`;
  };

  const breadcrumbsJsonLd = buildBreadcrumbJsonLd([
    { name: 'Home', item: getLocalizedHref('/') },
    { name: page.title, item: getLocalizedHref(`/${pageKey}`) },
  ]);

  const formatDate = (iso: string | null) => {
    if (!iso) return 'October 2026';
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

      <section>
        <div className="w legal" style={{ maxWidth: '820px' }}>
          <div className="crumb">
            <Link href={getLocalizedHref('/')}>Home</Link> / {page.title}
          </div>

          <h2>{page.title}</h2>
          <p className="sm m" style={{ marginBottom: '20px' }}>
            Last updated {formatDate(page.updatedAt)}.
          </p>

          <PlainTextBody content={page.body} />

          {pageKey === 'refund' && (
            <div style={{ marginTop: '30px' }}>
              <h3>Standard Cancellation Slabs</h3>
              <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '12px' }}>
                <thead>
                  <tr style={{ background: '#f5f5f5', textAlign: 'left' }}>
                    <th style={{ padding: '10px', border: '1px solid #ddd' }}>Time Before Departure</th>
                    <th style={{ padding: '10px', border: '1px solid #ddd' }}>Refund Percentage</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style={{ padding: '10px', border: '1px solid #ddd' }}>More than 24 hours</td>
                    <td style={{ padding: '10px', border: '1px solid #ddd', color: '#16a34a', fontWeight: 'bold' }}>100% Refund</td>
                  </tr>
                  <tr>
                    <td style={{ padding: '10px', border: '1px solid #ddd' }}>Between 12 and 24 hours</td>
                    <td style={{ padding: '10px', border: '1px solid #ddd' }}>80% Refund</td>
                  </tr>
                  <tr>
                    <td style={{ padding: '10px', border: '1px solid #ddd' }}>Between 4 and 12 hours</td>
                    <td style={{ padding: '10px', border: '1px solid #ddd' }}>50% Refund</td>
                  </tr>
                  <tr>
                    <td style={{ padding: '10px', border: '1px solid #ddd' }}>Less than 4 hours</td>
                    <td style={{ padding: '10px', border: '1px solid #ddd', color: '#dc2626' }}>0% (Non-refundable)</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
