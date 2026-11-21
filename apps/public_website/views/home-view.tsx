import Link from 'next/link';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { getDictionary } from '../lib/i18n';
import { Icon } from '../components/icon';
import { HomeSearchForm } from '../components/home-search-form';
import { PromotionalBannerCarousel } from '../components/promotional-banner-carousel';
import { PopularRouteGrid } from '../components/popular-route-grid';
import { StructuredDataScript } from '../components/structured-data-script';
import { buildOrganizationJsonLd, buildWebSiteJsonLd } from '../lib/seo-metadata-builder';
import { getBookingAppBaseUrl } from '../lib/booking-app-links';

interface HomeViewProps {
  locale?: string;
}

export async function HomeView({ locale = 'en' }: HomeViewProps) {
  const api = getPublicApiClient();
  const [cities, popularRoutes, banners, offers, contact] = await Promise.all([
    api.cities(),
    api.popularRoutes(),
    api.banners(),
    api.offers(),
    api.contact(),
  ]);

  const dict = getDictionary(locale);
  const orgJsonLd = buildOrganizationJsonLd(contact.phone);
  const webSiteJsonLd = buildWebSiteJsonLd();

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return iso;
    }
  };

  return (
    <>
      <StructuredDataScript data={[orgJsonLd, webSiteJsonLd]} />

      <div className="hero">
        <div className="w">
          <h1>{dict.hero.title}</h1>
          <p>{dict.hero.subtitle}</p>
        </div>
      </div>

      <div className="w">
        <HomeSearchForm cities={cities} locale={locale} />
      </div>

      <PromotionalBannerCarousel banners={banners} />

      <section>
        <div className="w">
          <h2>{dict.why.title}</h2>
          <p className="lead">{dict.why.subtitle}</p>
          <div className="g4">
            <div className="feat">
              <span className="i">
                <Icon name="shield" size={24} />
              </span>
              <div>
                <b>{dict.why.verifiedOperators}</b>
                <p className="sm m">{dict.why.verifiedOperatorsDesc}</p>
              </div>
            </div>

            <div className="feat">
              <span className="i">
                <Icon name="nav" size={24} />
              </span>
              <div>
                <b>{dict.why.liveTracking}</b>
                <p className="sm m">{dict.why.liveTrackingDesc}</p>
              </div>
            </div>

            <div className="feat">
              <span className="i">
                <Icon name="alert" size={24} />
              </span>
              <div>
                <b>{dict.why.womenSafety}</b>
                <p className="sm m">{dict.why.womenSafetyDesc}</p>
              </div>
            </div>

            <div className="feat">
              <span className="i">
                <Icon name="refresh" size={24} />
              </span>
              <div>
                <b>{dict.why.easyRefunds}</b>
                <p className="sm m">{dict.why.easyRefundsDesc}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section>
        <div className="w">
          <h2>{dict.popularRoutes.title}</h2>
          <p className="lead">{dict.popularRoutes.subtitle}</p>
          <PopularRouteGrid routes={popularRoutes} locale={locale} />
        </div>
      </section>

      {offers && offers.length > 0 && (
        <section>
          <div className="w">
            <h2>{dict.offers.title}</h2>
            <div className="g4">
              {offers.slice(0, 4).map((o) => (
                <div key={o.code} className="c">
                  <b style={{ fontSize: '16px' }}>{o.code}</b>
                  <p className="sm m" style={{ margin: '6px 0' }}>
                    {o.description}
                  </p>
                  <span className="sm m">Valid till {formatDate(o.validTill)}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section>
        <div className="w">
          <div className="app">
            <div>
              <h2 style={{ color: '#fff' }}>{dict.app.title}</h2>
              <p style={{ opacity: 0.85, marginTop: '6px' }}>{dict.app.subtitle}</p>
            </div>
            <div className="row rw">
              <a
                className="badge"
                href={getBookingAppBaseUrl()}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Icon name="play" size={16} /> Google Play
              </a>
              <a
                className="badge"
                href={getBookingAppBaseUrl()}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Icon name="phone" size={16} /> App Store
              </a>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
