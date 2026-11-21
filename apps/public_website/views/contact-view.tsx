'use client';

import { useState } from 'react';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import type { ContactView } from '../lib/types';

interface ContactViewProps {
  contactInfo: ContactView;
}

export function ContactView({ contactInfo }: ContactViewProps) {
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [pnr, setPnr] = useState('');
  const [message, setMessage] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const cleanName = name.trim();
    const cleanMobile = mobile.replace(/\D/g, '');
    const cleanMessage = message.trim();

    if (cleanName.length < 2) {
      setFeedback({ type: 'error', text: 'Enter your name' });
      return;
    }
    if (cleanMobile.length < 10) {
      setFeedback({ type: 'error', text: 'Enter a 10-digit mobile number' });
      return;
    }
    if (cleanMessage.length < 10) {
      setFeedback({ type: 'error', text: 'Write a few words about your question' });
      return;
    }

    setSubmitting(true);
    try {
      const api = getPublicApiClient();
      const res = await api.sendContactMessage({
        name: cleanName,
        mobile: cleanMobile,
        pnr: pnr.trim() || undefined,
        message: cleanMessage,
      });

      if (!res.success) {
        // Keep what was typed so the visitor can correct it
        setFeedback({ type: 'error', text: res.message });
        return;
      }
      setFeedback({ type: 'success', text: res.message });
      setName('');
      setMobile('');
      setPnr('');
      setMessage('');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to send message. Please try again.';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section>
      <div className="w g2">
        <div>
          <h2>Contact us</h2>
          <p className="lead">We usually reply within a few hours.</p>

          <dl className="kv">
            <dt>Phone</dt>
            <dd>{contactInfo.phone}</dd>
            <dt>WhatsApp</dt>
            <dd>{contactInfo.whatsapp}</dd>
            <dt>Email</dt>
            <dd>{contactInfo.email}</dd>
            <dt>Hours</dt>
            <dd>{contactInfo.hours}</dd>
            <dt>Safety desk (24 h)</dt>
            <dd>{contactInfo.emergency}</dd>
            <dt>Address</dt>
            <dd>{contactInfo.address}</dd>
          </dl>
        </div>

        <div className="c col">
          <h3>Send a message</h3>

          <form onSubmit={handleSubmit} className="col" noValidate>
            <div className="form-group">
              <label htmlFor="contact-name">Your name</label>
              <input
                id="contact-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your name"
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="contact-mobile">Mobile number</label>
              <input
                id="contact-mobile"
                type="tel"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="10-digit mobile number"
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="contact-pnr">PNR (if about a booking)</label>
              <input
                id="contact-pnr"
                type="text"
                value={pnr}
                onChange={(e) => setPnr(e.target.value)}
                placeholder="e.g. ABRK5001A"
              />
            </div>

            <div className="form-group">
              <label htmlFor="contact-message">Message</label>
              <textarea
                id="contact-message"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="How can our support team help you?"
                rows={4}
                required
              />
            </div>

            <button type="submit" className="cta" disabled={submitting}>
              {submitting ? 'Sending...' : 'Send'}
            </button>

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
