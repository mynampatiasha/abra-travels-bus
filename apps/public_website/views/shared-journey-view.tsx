import { notFound } from 'next/navigation';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { Icon } from '../components/icon';
import { LivePosition } from '../components/live-position';

interface SharedJourneyViewProps {
  token: string;
}

/**
 * The family view of a shared trip (Phase 5 trip sharing, GET /public/share/:token). It shows no
 * names or seats: only the route, the bus and its position, and it ends when the trip ends or the
 * traveller stops sharing.
 */
export async function SharedJourneyView({ token }: SharedJourneyViewProps) {
  const journey = await getPublicApiClient().sharedJourney(token);
  if (!journey) notFound();

  return (
    <section>
      <div className="w" style={{ maxWidth: '720px' }}>
        <h2>A bus journey shared with you</h2>

        {!journey.active ? (
          <div className="hb a" style={{ marginTop: '16px' }}>
            <Icon name="info" size={18} />
            <div>{journey.message || 'This link has expired or sharing was stopped.'}</div>
          </div>
        ) : (
          <div className="c" style={{ marginTop: '16px' }}>
            <div className="row bt">
              <b>
                {journey.route?.from} to {journey.route?.to}
              </b>
              <span className={`st ${journey.isLive ? 'g' : 'b'}`}>{journey.isLive ? 'LIVE' : 'NOT LIVE'}</span>
            </div>
            {journey.busRegistration && (
              <div className="sm m" style={{ marginTop: '4px' }}>
                Bus {journey.busRegistration}
              </div>
            )}
            <LivePosition
              latitude={journey.latitude}
              longitude={journey.longitude}
              isLive={journey.isLive}
              waitingText="The bus has not sent its position yet. Open this page again in a few minutes."
            />
          </div>
        )}
      </div>
    </section>
  );
}
