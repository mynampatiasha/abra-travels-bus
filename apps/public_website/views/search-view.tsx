import Link from 'next/link';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { HomeSearchForm } from '../components/home-search-form';
import { RouteScheduleSummary } from '../components/route-schedule-summary';
import { buildSearchHandoverUrl } from '../lib/booking-app-links';
import { todayInIndia } from '../lib/format-india-time';

interface SearchViewProps {
  from?: string;
  to?: string;
  date?: string;
  locale?: string;
}

export async function SearchView({
  from = '',
  to = '',
  date,
  locale = 'en',
}: SearchViewProps) {
  const api = getPublicApiClient();
  const cities = await api.cities();
  const todayStr = todayInIndia();
  const travelDate = date || todayStr;

  const trips = from && to ? await api.searchTrips(from, to, travelDate) : [];
  const handoverUrl = buildSearchHandoverUrl(from, to, travelDate);

  const getLocalizedHref = (path: string) => {
    if (!locale || locale === 'en') return path;
    return `/${locale}${path}`;
  };

  return (
    <section>
      <div className="w">
        <HomeSearchForm
          cities={cities}
          initialFrom={from}
          initialTo={to}
          initialDate={travelDate}
          locale={locale}
          handoverDirectly={false}
        />

        <div style={{ height: '24px' }}></div>

        <div className="crumb">
          <Link href={getLocalizedHref('/')}>Home</Link> / {from} to {to}
        </div>

        <div className="row bt rw" style={{ marginBottom: '14px' }}>
          <div>
            <h2>
              {from} to {to} buses
            </h2>
            <p className="lead" style={{ marginBottom: 0 }}>
              {travelDate} · {trips.length} buses found
            </p>
          </div>

          <a
            href={handoverUrl}
            className="cta sm"
            target="_blank"
            rel="noopener noreferrer"
          >
            Continue in Customer App →
          </a>
        </div>

        {trips.length > 0 ? (
          <>
            <RouteScheduleSummary trips={trips} />
            <p className="sm m mt" style={{ marginTop: '16px' }}>
              Booking and seat selection continue securely in the Abra Travels customer app.
            </p>
          </>
        ) : (
          <div className="c tc" style={{ padding: '36px 16px' }}>
            <h3>No buses on this date</h3>
            <p className="m" style={{ marginTop: '6px' }}>
              Try another date or route to find available buses.
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
