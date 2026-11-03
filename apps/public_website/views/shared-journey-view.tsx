import { notFound } from 'next/navigation';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { Icon } from '../components/icon';

interface SharedJourneyViewProps {
  token: string;
}

export async function SharedJourneyView({ token }: SharedJourneyViewProps) {
  const api = getPublicApiClient();
  const journey = await api.sharedJourney(token);

  if (!journey) {
    notFound();
  }

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString('en-IN', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <section>
      <div className="w" style={{ maxWidth: '720px' }}>
        <h2>{journey.customerFirstName} is sharing a bus journey with you</h2>

        {journey.status !== 'ACTIVE' ? (
          <div className="hb a" style={{ marginTop: '16px' }}>
            <Icon name="info" size={18} />
            <div>This link has expired or sharing was stopped.</div>
          </div>
        ) : (
          <div className="c" style={{ marginTop: '16px' }}>
            <div className="row bt">
              <b>{journey.route}</b>
              <span className="st g">LIVE JOURNEY</span>
            </div>

            <div className="sm m" style={{ marginTop: '4px' }}>
              {journey.operator} · {formatDate(journey.departureAt)} · {journey.bus}
            </div>

            {journey.liveLocation ? (
              <div style={{ marginTop: '16px' }}>
                <div className="map">
                  <svg width="100%" height="100%" style={{ position: 'absolute', inset: 0 }}>
                    <path
                      d="M 50 180 Q 200 60 550 120"
                      stroke="#1677C8"
                      strokeWidth="4"
                      strokeDasharray="6 6"
                      fill="none"
                    />
                  </svg>
                  <div
                    className="pin grn"
                    style={{
                      left: `${journey.liveLocation.x}%`,
                      top: `${journey.liveLocation.y}%`,
                    }}
                  >
                    {journey.bus}
                  </div>
                </div>

                <div className="bar mt2" style={{ marginTop: '12px' }}>
                  <i style={{ width: `${journey.liveLocation.progress}%` }}></i>
                </div>

                <div className="sm m" style={{ marginTop: '6px' }}>
                  {journey.liveLocation.progress}% of the journey completed · Real-time safety link
                </div>
              </div>
            ) : (
              <div className="hb b" style={{ marginTop: '16px' }}>
                <Icon name="clock" size={18} />
                <div>The bus has not started yet. This page updates by itself.</div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
