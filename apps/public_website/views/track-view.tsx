'use client';

import { useState } from 'react';
import { Icon } from '../components/icon';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import type { TrackingBookingView } from '../lib/types';

interface TrackViewProps {
  initialPnr?: string;
}

export function TrackView({ initialPnr = '' }: TrackViewProps) {
  const [pnr, setPnr] = useState(initialPnr);
  const [searchedPnr, setSearchedPnr] = useState('');
  const [result, setResult] = useState<TrackingBookingView | null>(null);
  const [notFoundPnr, setNotFoundPnr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = pnr.trim().toUpperCase();
    if (!clean) return;

    setLoading(true);
    setNotFoundPnr(null);
    setResult(null);
    setSearchedPnr(clean);

    try {
      const api = getPublicApiClient();
      const booking = await api.trackBooking(clean);
      if (booking) {
        setResult(booking);
      } else {
        setNotFoundPnr(clean);
      }
    } catch {
      setNotFoundPnr(clean);
    } finally {
      setLoading(false);
    }
  };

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
        <h2>Track your bus</h2>
        <p className="lead">Enter the PNR from your ticket.</p>

        <form onSubmit={handleTrack} className="row" style={{ gap: '10px' }}>
          <div className="grow">
            <input
              type="text"
              value={pnr}
              onChange={(e) => setPnr(e.target.value)}
              placeholder="e.g. ABRK5001A"
              style={{
                width: '100%',
                height: '48px',
                padding: '0 14px',
                border: '1px solid var(--ln)',
                borderRadius: '12px',
                background: 'var(--card)',
                fontWeight: 600,
              }}
              required
            />
          </div>
          <button type="submit" className="cta" style={{ minHeight: '48px' }} disabled={loading}>
            <Icon name="search" size={18} />
            {loading ? 'Searching...' : 'Track'}
          </button>
        </form>

        <div style={{ marginTop: '24px' }}>
          {notFoundPnr && (
            <div className="hb r">
              <Icon name="alert" size={18} />
              <div>No booking with PNR {notFoundPnr}. Check the PNR on your ticket.</div>
            </div>
          )}

          {result && (
            <div className="c">
              <div className="row bt">
                <b>{result.route}</b>
                <span className={`st ${result.status === 'IN_TRANSIT' ? 'g' : 'b'}`}>
                  {result.status}
                </span>
              </div>

              <div className="sm m" style={{ marginTop: '4px' }}>
                {result.operator} · {formatDate(result.departureAt)} · {result.bus}
              </div>

              {result.liveLocation ? (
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
                        left: `${result.liveLocation.x}%`,
                        top: `${result.liveLocation.y}%`,
                      }}
                    >
                      {result.bus}
                    </div>
                  </div>

                  <div className="bar mt2" style={{ marginTop: '12px' }}>
                    <i style={{ width: `${result.liveLocation.progress}%` }}></i>
                  </div>

                  <div className="sm m" style={{ marginTop: '6px' }}>
                    {result.liveLocation.progress}% of the way · Live GPS tracking active
                  </div>
                </div>
              ) : (
                <div className="hb b" style={{ marginTop: '16px' }}>
                  <Icon name="nav" size={18} />
                  <div>Live location appears when the driver starts the trip.</div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
