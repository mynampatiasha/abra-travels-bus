'use client';

import { useState } from 'react';
import { Icon } from '../components/icon';
import { LivePosition } from '../components/live-position';
import { RefreshBar } from '../components/refresh-bar';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import type { TrackingBookingView } from '../lib/types';

interface TrackViewProps {
  initialPnr?: string;
}

const STATUS_WORDS: Record<string, string> = {
  SCHEDULED: 'Not started',
  BOARDING: 'Boarding',
  DEPARTED: 'On the way',
  IN_TRANSIT: 'On the way',
  DELAYED: 'Delayed',
  ARRIVED: 'Arrived',
  CANCELLED: 'Cancelled',
};

const inputStyle = {
  width: '100%',
  height: '48px',
  padding: '0 14px',
  border: '1px solid var(--ln)',
  borderRadius: '12px',
  background: 'var(--card)',
  fontWeight: 600,
} as const;

/** Track my bus (master plan H.5): the PNR and the phone number used for the booking. */
export function TrackView({ initialPnr = '' }: TrackViewProps) {
  const [pnr, setPnr] = useState(initialPnr);
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState<TrackingBookingView | null>(null);
  const [loading, setLoading] = useState(false);
  // What was searched, so a refresh is not changed by typing in the form
  const [tracked, setTracked] = useState<{ pnr: string; phone: string } | null>(null);

  const refresh = async () => {
    if (!tracked) return false;
    const next = await getPublicApiClient().trackBooking(tracked.pnr, tracked.phone);
    if (!next.found) return false;
    setResult(next);
    return true;
  };

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = pnr.trim().toUpperCase();
    if (!clean || !phone.trim()) return;
    setLoading(true);
    setResult(null);
    try {
      setTracked({ pnr: clean, phone: phone.trim() });
      setResult(await getPublicApiClient().trackBooking(clean, phone.trim()));
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (iso?: string) => {
    if (!iso) return '';
    return new Date(iso).toLocaleString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Kolkata',
    });
  };

  return (
    <section>
      <div className="w" style={{ maxWidth: '720px' }}>
        <h2>Track your bus</h2>
        <p className="lead">Enter the PNR from your ticket and the phone number you booked with.</p>

        <form onSubmit={handleTrack} className="row rw" style={{ gap: '10px' }}>
          <div className="grow">
            <input
              type="text"
              aria-label="PNR"
              value={pnr}
              onChange={(e) => setPnr(e.target.value)}
              placeholder="PNR"
              style={inputStyle}
              maxLength={40}
              required
            />
          </div>
          <div className="grow">
            <input
              type="tel"
              aria-label="Phone number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone number"
              style={inputStyle}
              maxLength={20}
              required
            />
          </div>
          <button type="submit" className="cta" style={{ minHeight: '48px' }} disabled={loading}>
            <Icon name="search" size={18} />
            {loading ? 'Searching...' : 'Track'}
          </button>
        </form>

        <div style={{ marginTop: '24px' }}>
          {result && !result.found && (
            <div className="hb r">
              <Icon name="alert" size={18} />
              <div>{result.message || 'We could not find a trip for this PNR and phone number.'}</div>
            </div>
          )}

          {result && result.found && (
            <div className="c">
              <div className="row bt">
                <b>
                  {result.route?.from} to {result.route?.to}
                </b>
                <span className={`st ${result.status === 'CANCELLED' ? 'r' : result.isLive ? 'g' : 'b'}`}>
                  {STATUS_WORDS[result.status ?? ''] ?? result.status}
                </span>
              </div>
              <div className="sm m" style={{ marginTop: '4px' }}>
                {[result.operator, formatDate(result.departureAt), result.busType].filter(Boolean).join(' · ')}
              </div>
              {result.status !== 'CANCELLED' && result.status !== 'ARRIVED' && (
                <>
                  <RefreshBar key={tracked?.pnr} refresh={refresh} />
                  <LivePosition
                    latitude={result.latitude}
                    longitude={result.longitude}
                    lastSeenSecondsAgo={result.lastSeenSecondsAgo}
                    isLive={result.isLive}
                    etaMinutes={result.etaMinutes}
                    speed={result.speed}
                    delayMinutes={result.delayMinutes}
                    nextStopName={result.nextStopName}
                    progressPercent={result.progressPercent}
                    stops={result.stops}
                    waitingText="The bus position appears when the driver starts the trip."
                  />
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
