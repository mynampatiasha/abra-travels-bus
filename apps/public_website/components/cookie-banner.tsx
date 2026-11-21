'use client';

import { useState, useEffect } from 'react';
import { getDictionary } from '../lib/i18n';

interface CookieBannerProps {
  locale?: string;
}

export function CookieBanner({ locale = 'en' }: CookieBannerProps) {
  const [mounted, setMounted] = useState(false);
  const [cookieChoice, setCookieChoice] = useState<string | null>('pending');
  const dict = getDictionary(locale);

  useEffect(() => {
    // localStorage exists only in the browser, so it is read after hydration (reading it during render would mismatch the server HTML).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMounted(true);
    const saved = localStorage.getItem('abra_w_cookie');
    if (saved) {
      setCookieChoice(saved);
    } else {
      // By default, non-essential cookies are declined
      setCookieChoice(null);
    }
  }, []);

  if (!mounted || cookieChoice !== null) {
    return null;
  }

  const handleChoice = (val: 'min' | 'all') => {
    localStorage.setItem('abra_w_cookie', val);
    setCookieChoice(val);
  };

  return (
    <aside
      className="cookie"
      role="dialog"
      aria-labelledby="cookie-banner-text"
      aria-live="polite"
    >
      <span id="cookie-banner-text" className="grow sm">
        {dict.cookie.text}
      </span>
      <button
        type="button"
        className="cta sm gh"
        onClick={() => handleChoice('min')}
      >
        {dict.cookie.onlyNecessary}
      </button>
      <button
        type="button"
        className="cta sm"
        onClick={() => handleChoice('all')}
      >
        {dict.cookie.accept}
      </button>
    </aside>
  );
}
