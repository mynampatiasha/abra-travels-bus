'use client';

import type { JourneyStop } from '../lib/types';
import { BusMap } from './bus-map';
import { Icon } from './icon';

export interface LivePositionProps {
  latitude?: number | undefined;
  longitude?: number | undefined;
  lastSeenSecondsAgo?: number | undefined;
  isLive?: boolean | undefined;
  etaMinutes?: number | undefined;
  speed?: number | undefined;
  delayMinutes?: number | undefined;
  nextStopName?: string | undefined;
  progressPercent?: number | undefined;
  stops?: JourneyStop[] | undefined;
  routePolyline?: string | undefined;
  waitingText: string;
}

function agoText(seconds: number): string {
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return `${hours} h ago`;
}

function durationText(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/**
 * Where the bus is, from the last position the driver app sent. No position means no map:
 * the page says so plainly instead of drawing one.
 */
export function LivePosition(props: LivePositionProps) {
  const { latitude, longitude, lastSeenSecondsAgo, isLive, etaMinutes, speed, delayMinutes, nextStopName, progressPercent } = props;
  const stops = props.stops ?? [];
  // The estimate stops at nought once the timetable time has gone by; a bus that is still
  // far away must not be shown as "0 min" from arriving
  const overdue = etaMinutes === 0 && typeof progressPercent === 'number' && progressPercent < 95;

  if (typeof latitude !== 'number' || typeof longitude !== 'number') {
    return (
      <div className="hb b" style={{ marginTop: '16px' }}>
        <Icon name="nav" size={18} />
        <div>{props.waitingText}</div>
      </div>
    );
  }
  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${latitude.toFixed(5)},${longitude.toFixed(5)}`;
  return (
    <div style={{ marginTop: '16px' }}>
      <div className={`hb ${isLive ? 'g' : 'a'}`}>
        <Icon name="nav" size={18} />
        <div>
          {isLive ? 'Live position' : 'Signal lost. Last known position'}
          {typeof lastSeenSecondsAgo === 'number' ? `, ${agoText(lastSeenSecondsAgo)}` : ''}
        </div>
      </div>

      {typeof progressPercent === 'number' && (
        <div className="progress" role="progressbar" aria-label="Journey progress" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${Math.min(100, Math.max(0, progressPercent))}%` }} />
        </div>
      )}

      <div className="facts">
        {overdue && (
          <div>
            <span className="sm m">Arrival</span>
            <b>Scheduled time has passed</b>
          </div>
        )}
        {!overdue && typeof etaMinutes === 'number' && (
          <div>
            <span className="sm m">Arrives in about</span>
            <b>{durationText(etaMinutes)}</b>
          </div>
        )}
        {nextStopName && (
          <div>
            <span className="sm m">Next stop</span>
            <b>{nextStopName}</b>
          </div>
        )}
        {isLive && typeof speed === 'number' && (
          <div>
            <span className="sm m">Speed</span>
            <b>{Math.round(speed)} km/h</b>
          </div>
        )}
        {typeof delayMinutes === 'number' && delayMinutes > 0 && (
          <div>
            <span className="sm m">Delay</span>
            <b>{durationText(delayMinutes)}</b>
          </div>
        )}
      </div>

      <BusMap latitude={latitude} longitude={longitude} stops={stops} routePolyline={props.routePolyline} />
      <p style={{ marginTop: '8px' }}>
        <a href={mapUrl} target="_blank" rel="noopener noreferrer">
          Open the bus position on a map
        </a>
      </p>

      {stops.length > 0 && (
        <ol className="stops" aria-label="Stops">
          {stops.map((stop, index) => (
            <li key={`${stop.name}-${index}`}>
              <span className={stop.arrived ? 'm' : undefined}>{stop.name}</span>
              <span className="sm m">
                {stop.arrived
                  ? 'Passed'
                  : typeof stop.etaMinutes === 'number' && !(overdue && stop.etaMinutes === 0)
                    ? `in ${durationText(stop.etaMinutes)}`
                    : ''}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
