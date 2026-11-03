import Link from 'next/link';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { StructuredDataScript } from '../components/structured-data-script';
import { buildFaqJsonLd, buildBreadcrumbJsonLd } from '../lib/seo-metadata-builder';

interface HelpViewProps {
  locale?: string;
}

export async function HelpView({ locale = 'en' }: HelpViewProps) {
  const api = getPublicApiClient();
  const faqs = await api.faqs();

  const categories = Array.from(new Set(faqs.map((f) => f.category)));

  const getLocalizedHref = (path: string) => {
    if (!locale || locale === 'en') return path;
    return `/${locale}${path}`;
  };

  const faqJsonLd = buildFaqJsonLd(
    faqs.map((f) => ({ question: f.question, answer: f.answer })),
  );

  const breadcrumbsJsonLd = buildBreadcrumbJsonLd([
    { name: 'Home', item: getLocalizedHref('/') },
    { name: 'Help centre', item: getLocalizedHref('/help') },
  ]);

  return (
    <>
      <StructuredDataScript data={[breadcrumbsJsonLd, faqJsonLd]} />

      <section>
        <div className="w" style={{ maxWidth: '820px' }}>
          <h2>Help centre</h2>
          <p className="lead">
            Answers about bookings, cancellations, payments, travel and safety.
          </p>

          {categories.map((cat) => (
            <div key={cat} style={{ marginTop: '24px' }}>
              <h3 style={{ marginBottom: '10px' }}>{cat}</h3>
              <div className="c">
                {faqs
                  .filter((f) => f.category === cat)
                  .map((f) => (
                    <details key={f.id} className="faq">
                      <summary>{f.question}</summary>
                      <p className="sm m" style={{ paddingBottom: '10px' }}>
                        {f.answer}
                      </p>
                    </details>
                  ))}
              </div>
            </div>
          ))}

          <p className="mt" style={{ marginTop: '28px' }}>
            Still need help?{' '}
            <Link
              href={getLocalizedHref('/contact')}
              style={{ color: 'var(--b)', fontWeight: 600 }}
            >
              Contact us
            </Link>
          </p>
        </div>
      </section>
    </>
  );
}
