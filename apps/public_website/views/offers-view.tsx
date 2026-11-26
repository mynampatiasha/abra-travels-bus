'use client';

import { useState } from 'react';
import { getDictionary } from '../lib/i18n';
import { emailLink, fill, openShare, whatsAppLink } from '../lib/share-links';
import type { PublicOfferView } from '../lib/types';

interface OffersViewProps {
  offers: PublicOfferView[];
  /** The page's language; the codes, buttons and prefilled messages follow it. */
  locale?: string;
}

/** WhatsApp's colour, for the text of its button. */
const WHATSAPP_GREEN = '#128C7E';
/** Every share button is at least 48 px, an easy target for a finger. */
const TOUCH = { minHeight: '48px', minWidth: '48px' } as const;

export function OffersView({ offers, locale = 'en' }: OffersViewProps) {
  const t = getDictionary(locale).offers;
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const say = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice(null), 2500);
  };

  const handleCopy = (code: string) => {
    try {
      void navigator.clipboard.writeText(code);
    } catch {
      // fallback
    }
    setCopiedCode(code);
    say(t.codeCopied);
    setTimeout(() => setCopiedCode(null), 2500);
  };

  const messageOf = (o: PublicOfferView) => fill(t.shareMessage, { code: o.code, offer: o.description });

  const handleWhatsApp = async (o: PublicOfferView) => {
    const message = messageOf(o);
    if (!(await openShare(whatsAppLink(message), message))) say(t.shareFallback);
  };

  const handleEmail = async (o: PublicOfferView) => {
    const message = messageOf(o);
    await openShare(emailLink(fill(t.shareSubject, { code: o.code }), message), message);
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
        <h2>{t.title}</h2>
        <p className="lead">{t.subtitle}</p>

        {offers.length === 0 ? (
          <div className="c">
            <p className="m">{t.none}</p>
          </div>
        ) : (
          <div className="g3">
            {offers.map((o) => (
              <div key={o.code} className="c col">
                <div className="row bt">
                  <b style={{ fontSize: '18px' }}>{o.code}</b>
                  <span className="row" style={{ gap: '6px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="cta sm gh"
                      style={TOUCH}
                      onClick={() => handleCopy(o.code)}
                    >
                      {copiedCode === o.code ? t.copied : t.copy}
                    </button>
                    <button
                      type="button"
                      className="cta sm gh"
                      style={{ ...TOUCH, color: WHATSAPP_GREEN }}
                      aria-label={fill(t.whatsappLabel, { code: o.code })}
                      data-testid={`offer-whatsapp-${o.code}`}
                      onClick={() => void handleWhatsApp(o)}
                    >
                      {t.whatsapp}
                    </button>
                    <button
                      type="button"
                      className="cta sm gh"
                      style={TOUCH}
                      aria-label={fill(t.emailLabel, { code: o.code })}
                      data-testid={`offer-email-${o.code}`}
                      onClick={() => void handleEmail(o)}
                    >
                      {t.email}
                    </button>
                  </span>
                </div>

                <p style={{ margin: '4px 0' }}>{o.description}</p>

                {o.terms && o.terms.length > 0 && (
                  <ul className="sm m" style={{ paddingLeft: '18px', margin: '4px 0' }}>
                    {o.terms.map((term, idx) => (
                      <li key={idx}>{term}</li>
                    ))}
                  </ul>
                )}

                <span className="sm m" style={{ marginTop: 'auto' }}>
                  {fill(t.validTill, { date: formatDate(o.validTill) })}
                </span>
              </div>
            ))}
          </div>
        )}

        {notice && (
          <div className="toast" role="alert">
            {notice}
          </div>
        )}
      </div>
    </section>
  );
}
