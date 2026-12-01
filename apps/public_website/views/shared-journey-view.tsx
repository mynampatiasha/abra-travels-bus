import { notFound } from 'next/navigation';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { SharedJourneyLive } from '../components/shared-journey-live';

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

        <SharedJourneyLive token={token} initial={journey} />
      </div>
    </section>
  );
}
