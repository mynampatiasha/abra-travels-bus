'use client';

import { useState } from 'react';
import { Icon } from '../components/icon';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import type { CityView } from '../lib/types';

interface PartnerViewProps {
  cities: CityView[];
}

export function PartnerView({ cities }: PartnerViewProps) {
  const [companyName, setCompanyName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [city, setCity] = useState(cities[0]?.name ?? '');
  const [fleetSize, setFleetSize] = useState('5');
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const cleanCompany = companyName.trim();
    const cleanOwner = ownerName.trim();
    const cleanEmail = email.trim();
    const cleanMobile = mobile.replace(/\D/g, '');
    const numBuses = parseInt(fleetSize, 10) || 1;

    if (cleanCompany.length < 3) {
      setFeedback({ type: 'error', text: 'Enter the company name' });
      return;
    }
    if (cleanOwner.length < 2) {
      setFeedback({ type: 'error', text: 'Enter the owner name' });
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) {
      setFeedback({ type: 'error', text: 'Enter a valid email' });
      return;
    }
    if (cleanMobile.length < 10) {
      setFeedback({ type: 'error', text: 'Enter a 10-digit mobile number' });
      return;
    }

    setSubmitting(true);
    try {
      const api = getPublicApiClient();
      const res = await api.sendPartnerEnquiry({
        companyName: cleanCompany,
        ownerName: cleanOwner,
        email: cleanEmail,
        mobile: cleanMobile,
        city,
        fleetSize: numBuses,
      });

      if (!res.success) {
        // Keep what was typed so the visitor can correct it
        setFeedback({ type: 'error', text: res.message });
        return;
      }
      setFeedback({ type: 'success', text: res.message });
      setCompanyName('');
      setOwnerName('');
      setEmail('');
      setMobile('');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Submission failed. Please try again.';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section>
      <div className="w g2">
        <div>
          <h2>Partner with Abra Travels</h2>
          <p className="lead">
            Sell your seats to thousands of travellers, get paid every week and manage everything from the Abra partner portal.
          </p>

          <div className="col" style={{ gap: '16px' }}>
            <div className="feat">
              <span className="i">
                <Icon name="check" size={20} />
              </span>
              <div>
                <b>Approved in 1 to 2 days</b>
                <p className="sm m">Upload your documents online; our team verifies them.</p>
              </div>
            </div>

            <div className="feat">
              <span className="i">
                <Icon name="check" size={20} />
              </span>
              <div>
                <b>Your fares, your schedule</b>
                <p className="sm m">You set fares and timings. Abra keeps an agreed commission.</p>
              </div>
            </div>

            <div className="feat">
              <span className="i">
                <Icon name="check" size={20} />
              </span>
              <div>
                <b>Weekly payouts</b>
                <p className="sm m">Clear statements for every trip and booking.</p>
              </div>
            </div>

            <div className="feat">
              <span className="i">
                <Icon name="check" size={20} />
              </span>
              <div>
                <b>Free operational tools</b>
                <p className="sm m">Seat layouts, trips, drivers, bookings and live tracking.</p>
              </div>
            </div>
          </div>
        </div>

        <div className="c col">
          <h3>Tell us about your company</h3>

          <form onSubmit={handleSubmit} className="col" noValidate>
            <div className="form-group">
              <label htmlFor="partner-company">Company name</label>
              <input
                id="partner-company"
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g. Royal Travels"
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="partner-owner">Owner name</label>
              <input
                id="partner-owner"
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Full name"
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="partner-email">Email</label>
              <input
                id="partner-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@example.com"
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="partner-mobile">Mobile number</label>
              <input
                id="partner-mobile"
                type="tel"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="10-digit mobile number"
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="partner-city">City</label>
              <select
                id="partner-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              >
                {cities.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="partner-fleet">Number of buses</label>
              <input
                id="partner-fleet"
                type="number"
                min="1"
                value={fleetSize}
                onChange={(e) => setFleetSize(e.target.value)}
                required
              />
            </div>

            <button type="submit" className="cta" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Send'}
            </button>

            <p className="sm m" style={{ marginTop: '4px' }}>
              The Abra team contacts you and sends an invitation to the partner portal.
            </p>

            {feedback && (
              <div
                className={`hb ${feedback.type === 'error' ? 'r' : 'g'}`}
                role="alert"
                style={{ marginTop: '10px' }}
              >
                <div>{feedback.text}</div>
              </div>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
