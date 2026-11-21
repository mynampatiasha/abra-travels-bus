'use client';

import { useState } from 'react';
import { Icon } from '../components/icon';
import type { PublicOfferView } from '../lib/types';

interface OffersViewProps {
  offers: PublicOfferView[];
}

export function OffersView({ offers }: OffersViewProps) {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const handleCopy = (code: string) => {
    try {
      navigator.clipboard.writeText(code);
    } catch {
      // fallback
    }
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2500);
  };

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
    } catch {
      return iso;
    }
  };

  return (
    <section>
      <div className="w">
        <h2>Offers</h2>
        <p className="lead">Use these codes in the app at checkout.</p>

        {offers.length === 0 ? (
          <div className="c">
            <p className="m">No active offers right now. Check back soon!</p>
          </div>
        ) : (
          <div className="g3">
            {offers.map((o) => (
              <div key={o.code} className="c col">
                <div className="row bt">
                  <b style={{ fontSize: '18px' }}>{o.code}</b>
                  <button
                    type="button"
                    className="cta sm gh"
                    onClick={() => handleCopy(o.code)}
                  >
                    {copiedCode === o.code ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <p style={{ margin: '4px 0' }}>{o.description}</p>

                {o.terms && o.terms.length > 0 && (
                  <ul className="sm m" style={{ paddingLeft: '18px', margin: '4px 0' }}>
                    {o.terms.map((t, idx) => (
                      <li key={idx}>{t}</li>
                    ))}
                  </ul>
                )}

                <span className="sm m" style={{ marginTop: 'auto' }}>
                  Valid till {formatDate(o.validTill)}
                </span>
              </div>
            ))}
          </div>
        )}

        {copiedCode && (
          <div className="toast" role="alert">
            Coupon code copied!
          </div>
        )}
      </div>
    </section>
  );
}
