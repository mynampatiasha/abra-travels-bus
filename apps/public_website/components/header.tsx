'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Icon } from './icon';
import { LANGUAGE_OPTIONS, Locale, LOCALES } from '../lib/i18n';
import { getDictionary } from '../lib/i18n';
import { getBookingAppBaseUrl } from '../lib/booking-app-links';

interface HeaderProps {
  locale?: string;
}

export function Header({ locale = 'en' }: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const pathname = usePathname();
  const router = useRouter();
  const dict = getDictionary(locale);

  useEffect(() => {
    const savedTheme = (localStorage.getItem('abra_m_theme') as 'light' | 'dark') || 'light';
    // localStorage exists only in the browser, so the saved theme is applied after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTheme(savedTheme);
    document.documentElement.setAttribute('data-theme', savedTheme);
  }, []);

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
    localStorage.setItem('abra_m_theme', nextTheme);
    document.documentElement.setAttribute('data-theme', nextTheme);
  };

  const getLocalizedHref = (path: string) => {
    if (!locale || locale === 'en') {
      return path;
    }
    return `/${locale}${path}`;
  };

  const handleLanguageChange = (newLocale: string) => {
    const segments = pathname.split('/').filter(Boolean);
    const hasLocalePrefix = LOCALES.includes(segments[0] as Locale);
    const pathWithoutLocale = hasLocalePrefix ? segments.slice(1).join('/') : segments.join('/');

    if (newLocale === 'en') {
      router.push(`/${pathWithoutLocale}`);
    } else {
      router.push(`/${newLocale}/${pathWithoutLocale}`);
    }
  };

  const navItems = [
    { href: '/', label: dict.nav.busTickets },
    { href: '/routes', label: dict.nav.routes },
    { href: '/offers', label: dict.nav.offers },
    { href: '/track', label: dict.nav.trackBus },
    { href: '/partner', label: dict.nav.partnerWithUs },
    { href: '/help', label: dict.nav.help },
  ];

  return (
    <header className="top">
      <div className="w">
        <Link href={getLocalizedHref('/')} className="logo">
          <span>
            <Icon name="bus" size={20} />
          </span>
          Abra Travels
        </Link>

        <nav className={`mn ${menuOpen ? 'open' : ''}`} aria-label="Main navigation">
          {navItems.map((item) => {
            const fullHref = getLocalizedHref(item.href);
            const isActive = pathname === fullHref || (item.href !== '/' && pathname.startsWith(fullHref));
            return (
              <Link
                key={item.href}
                href={fullHref}
                className={isActive ? 'on' : ''}
                onClick={() => setMenuOpen(false)}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <select
          value={locale}
          onChange={(e) => handleLanguageChange(e.target.value)}
          aria-label="Language selector"
          className="ch"
        >
          {LANGUAGE_OPTIONS.map((opt) => (
            <option key={opt.code} value={opt.code}>
              {opt.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle theme"
          className="swapb"
          style={{ width: '38px', height: '38px', marginBottom: 0 }}
        >
          <Icon name={theme === 'light' ? 'moon' : 'sun'} size={18} />
        </button>

        <a
          href={getBookingAppBaseUrl()}
          className="cta sm"
          target="_blank"
          rel="noopener noreferrer"
        >
          {dict.nav.getApp}
        </a>

        <button
          type="button"
          className="burger"
          aria-label="Toggle menu"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          <Icon name="flag" size={18} />
        </button>
      </div>
    </header>
  );
}
