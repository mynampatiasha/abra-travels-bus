import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { Icon } from '../components/icon';
import { RouteScheduleSummary } from '../components/route-schedule-summary';
import { StructuredDataScript } from '../components/structured-data-script';
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildBusTripJsonLd,
} from '../lib/seo-metadata-builder';
import { buildSearchHandoverUrl } from '../lib/booking-app-links';
import { todayInIndia } from '../lib/format-india-time';

interface RouteViewProps {
  fromSlug: string;
  toSlug: string;
  locale?: string;
}

export async function RouteView({ fromSlug, toSlug, locale = 'en' }: RouteViewProps) {
  const api = getPublicApiClient();
  const route = await api.routePage(fromSlug, toSlug);

  if (!route) {
    notFound();
  }

  const getLocalizedHref = (path: string) => {
    if (!locale || locale === 'en') return path;
    return `/${locale}${path}`;
  };

  const todayStr = todayInIndia();
  const liveSearchUrl = buildSearchHandoverUrl(route.origin, route.destination, todayStr);
  const lowestFareRs = route.lowestFarePaise !== null ? (route.lowestFarePaise / 100).toFixed(0) : null;

  const breadcrumbsJsonLd = buildBreadcrumbJsonLd([
    { name: 'Home', item: getLocalizedHref('/') },
    { name: 'Routes', item: getLocalizedHref('/routes') },
    { name: `${route.origin} to ${route.destination}`, item: getLocalizedHref(`/bus-tickets/${route.slug}`) },
  ]);

  const faqsJsonLd = buildFaqJsonLd(route.faqs);

  const busTripJsonLd = route.upcomingTrips[0] && route.lowestFarePaise !== null
    ? buildBusTripJsonLd({
        origin: route.origin,
        destination: route.destination,
        departureTime: route.upcomingTrips[0].departureAt,
        busName: route.upcomingTrips[0].bus.name,
        operatorName: route.upcomingTrips[0].operator.name,
        pricePaise: route.lowestFarePaise as number,
      })
    : null;

  return (
    <>
      <StructuredDataScript
        data={[
          breadcrumbsJsonLd,
          faqsJsonLd,
          ...(busTripJsonLd ? [busTripJsonLd] : []),
        ]}
      />

      <section>
        <div className="w">
          <div className="crumb">
            <Link href={getLocalizedHref('/')}>Home</Link> /{' '}
            <Link href={getLocalizedHref('/routes')}>Routes</Link> /{' '}
            {route.origin} to {route.destination}
          </div>

          <h2>{route.origin} to {route.destination} bus tickets</h2>
          <p className="lead">
            {[route.distanceKm !== null ? `${route.distanceKm} km` : '', route.durationHours !== null ? `about ${route.durationHours} hours` : '', `${route.busesThisWeek} buses this week`, lowestFareRs ? `fares from ₹${lowestFareRs}` : ''].filter(Boolean).join(' · ')}
          </p>

          <div className="g4">
            <div className="c">
              <span className="sm m">Buses this week</span>
              <h2>{route.busesThisWeek}</h2>
            </div>
            <div className="c">
              <span className="sm m">Operators</span>
              <h2>{route.operatorCount}</h2>
            </div>
            <div className="c">
              <span className="sm m">Lowest fare</span>
              <h2>{lowestFareRs ? `₹${lowestFareRs}` : '-'}</h2>
            </div>
            <div className="c">
              <span className="sm m">Journey time</span>
              <h2>{route.durationHours !== null ? `${route.durationHours} h` : '-'}</h2>
            </div>
          </div>

          <div className="row bt" style={{ margin: '30px 0 14px' }}>
            <h3 style={{ margin: 0 }}>Upcoming schedule summary</h3>
            <a
              href={liveSearchUrl}
              className="cta sm"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="search" size={16} /> Search live buses
            </a>
          </div>

          <RouteScheduleSummary trips={route.upcomingTrips} />

          <h3 style={{ margin: '30px 0 12px' }}>Boarding and dropping points</h3>
          <div className="g2">
            <div className="c">
              <b style={{ display: 'block', marginBottom: '8px' }}>
                Boarding in {route.origin}
              </b>
              <div className="col">
                {route.boardingPoints.map((bp) => (
                  <div key={bp.id} className="sm row">
                    <Icon name="pin" size={16} className="m" />
                    <span>{bp.name}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="c">
              <b style={{ display: 'block', marginBottom: '8px' }}>
                Dropping in {route.destination}
              </b>
              <div className="col">
                {route.droppingPoints.map((dp) => (
                  <div key={dp.id} className="sm row">
                    <Icon name="flag" size={16} className="m" />
                    <span>{dp.name}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <h3 style={{ margin: '30px 0 12px' }}>Questions about this route</h3>
          <div className="c">
            {route.faqs.map((f, idx) => (
              <details key={idx} className="faq">
                <summary>{f.question}</summary>
                <p className="sm m" style={{ paddingBottom: '10px' }}>
                  {f.answer}
                </p>
              </details>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
