'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from './icon';
import { getDictionary } from '../lib/i18n';
import { todayInIndia } from '../lib/format-india-time';
import { buildSearchHandoverUrl } from '../lib/booking-app-links';
import type { CityView } from '../lib/types';

interface HomeSearchFormProps {
  cities: CityView[];
  initialFrom?: string;
  initialTo?: string;
  initialDate?: string;
  locale?: string;
  handoverDirectly?: boolean;
}

export function HomeSearchForm({
  cities,
  initialFrom,
  initialTo,
  initialDate,
  locale = 'en',
  handoverDirectly = true,
}: HomeSearchFormProps) {
  const router = useRouter();
  const dict = getDictionary(locale);

  const todayStr = todayInIndia();
  // Starts on real cities from the API (the first two), never on names typed into the code
  const [fromCity, setFromCity] = useState(initialFrom ?? cities[0]?.name ?? '');
  const [toCity, setToCity] = useState(initialTo ?? cities[1]?.name ?? '');
  const [travelDate, setTravelDate] = useState(initialDate || todayStr);
  const [errorToast, setErrorToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setErrorToast(msg);
    setTimeout(() => setErrorToast(null), 3000);
  };

  const handleSwap = () => {
    setFromCity(toCity);
    setToCity(fromCity);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (fromCity.toLowerCase() === toCity.toLowerCase()) {
      showToast('Origin and destination must be different.');
      return;
    }

    if (handoverDirectly) {
      const handoverUrl = buildSearchHandoverUrl(fromCity, toCity, travelDate);
      window.location.href = handoverUrl;
    } else {
      const prefix = locale === 'en' ? '' : `/${locale}`;
      router.push(
        `${prefix}/search?from=${encodeURIComponent(fromCity)}&to=${encodeURIComponent(toCity)}&date=${encodeURIComponent(travelDate)}`,
      );
    }
  };

  return (
    <form className="sbox" onSubmit={handleSubmit} role="search" aria-label="Bus trip search">
      <div className="fd">
        <label htmlFor="from-city-select">{dict.search.from}</label>
        <select
          id="from-city-select"
          value={fromCity}
          onChange={(e) => setFromCity(e.target.value)}
        >
          {cities.map((c) => (
            <option key={c.id} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      <button
        type="button"
        className="swapb"
        onClick={handleSwap}
        aria-label={dict.search.swap}
      >
        <Icon name="swap" size={18} />
      </button>

      <div className="fd">
        <label htmlFor="to-city-select">{dict.search.to}</label>
        <select
          id="to-city-select"
          value={toCity}
          onChange={(e) => setToCity(e.target.value)}
        >
          {cities.map((c) => (
            <option key={c.id} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      <div className="fd">
        <label htmlFor="travel-date-input">{dict.search.travelDate}</label>
        <input
          id="travel-date-input"
          type="date"
          min={todayStr}
          value={travelDate}
          onChange={(e) => setTravelDate(e.target.value)}
        />
      </div>

      <button type="submit" className="cta">
        <Icon name="search" size={18} />
        {dict.search.cta}
      </button>

      {errorToast && (
        <div className="toast" role="alert">
          {errorToast}
        </div>
      )}
    </form>
  );
}
