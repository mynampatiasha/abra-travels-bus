import { Icon } from './icon';
import { buildTripBookingUrl } from '../lib/booking-app-links';
import type { TripSummaryView } from '../lib/types';

interface RouteScheduleSummaryProps {
  trips: TripSummaryView[];
}

export function RouteScheduleSummary({ trips }: RouteScheduleSummaryProps) {
  if (!trips || trips.length === 0) {
    return (
      <div className="c">
        <p className="m">No buses scheduled yet.</p>
      </div>
    );
  }

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="col">
      {trips.map((t) => {
        const startingPaise = t.fare?.startingPaise ?? 0;
        const fareRs = (startingPaise / 100).toFixed(0);
        const durationMinutes = t.durationMinutes ?? 0;
        const hours = (durationMinutes / 60).toFixed(1);
        const bookingUrl = buildTripBookingUrl(t.id);

        return (
          <div key={t.id} className="c bus">
            <div>
              <b>{t.operator?.name ?? 'Verified Operator'}</b>
              <div className="sm m">
                {t.bus?.typeName ?? 'AC Sleeper'} · ★ {t.operator?.rating || 4.5}
              </div>
            </div>

            <div>
              <b>{formatTime(t.departureAt)}</b> → <b>{formatTime(t.arrivalAt)}</b>
              <div className="sm m">
                {hours} h · {t.seats?.available ?? 0} seats left
              </div>
            </div>

            <div>
              <span className="pr">₹{fareRs}</span>
              <div className="sm m">per seat</div>
            </div>

            <a
              href={bookingUrl}
              className="cta"
              target="_blank"
              rel="noopener noreferrer"
            >
              Book now
            </a>
          </div>
        );
      })}
    </div>
  );
}
