'use client';

import { useState } from 'react';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import type { SharedJourneyView } from '../lib/types';
import { Icon } from './icon';
import { LivePosition } from './live-position';
import { RefreshBar } from './refresh-bar';

/** The family view, kept up to date in the browser. */
export function SharedJourneyLive({ token, initial }: { token: string; initial: SharedJourneyView }) {
  const [journey, setJourney] = useState(initial);

  const refresh = async () => {
    const next = await getPublicApiClient().sharedJourney(token);
    if (!next) return false;
    setJourney(next);
    return true;
  };

  if (!journey.active) {
    return (
      <div className="hb a" style={{ marginTop: '16px' }}>
        <Icon name="info" size={18} />
        <div>{journey.message || 'This link has expired or sharing was stopped.'}</div>
      </div>
    );
  }
  return (
    <div className="c" style={{ marginTop: '16px' }}>
      <div className="row bt">
        <b>
          {journey.route?.from} to {journey.route?.to}
        </b>
        <span className={`st ${journey.isLive ? 'g' : 'b'}`}>{journey.isLive ? 'LIVE' : 'NOT LIVE'}</span>
      </div>
      <div className="sm m" style={{ marginTop: '4px' }}>
        {[journey.operatorName, journey.busRegistration ? `Bus ${journey.busRegistration}` : ''].filter(Boolean).join(' · ')}
      </div>
      <RefreshBar refresh={refresh} everySeconds={20} />
      <LivePosition
        latitude={journey.latitude}
        longitude={journey.longitude}
        lastSeenSecondsAgo={journey.lastSeenSecondsAgo}
        isLive={journey.isLive}
        etaMinutes={journey.etaMinutes}
        speed={journey.speed}
        delayMinutes={journey.delayMinutes}
        nextStopName={journey.nextStopName}
        progressPercent={journey.progressPercent}
        stops={journey.stops}
        routePolyline={journey.routePolyline}
        waitingText={
          journey.busStatus === 'ARRIVED'
            ? 'The bus has reached its destination.'
            : journey.busStatus === 'CANCELLED'
              ? 'This trip was cancelled.'
              : 'The bus has not sent its position yet. This page updates by itself.'
        }
      />
    </div>
  );
}
