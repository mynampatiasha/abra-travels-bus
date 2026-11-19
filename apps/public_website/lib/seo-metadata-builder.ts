import type { Metadata } from 'next';

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://abratravels.in';

export const SUPPORTED_LOCALES = ['en', 'kn', 'te', 'hi', 'ta', 'ml', 'mr', 'bn'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export function buildCanonicalUrl(path: string, locale?: string): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (!locale || locale === 'en') {
    return `${BASE_URL}${cleanPath}`;
  }
  return `${BASE_URL}/${locale}${cleanPath}`;
}

export function buildLanguageAlternates(path: string): Record<string, string> {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const alternates: Record<string, string> = {
    'x-default': `${BASE_URL}${cleanPath}`,
  };
  for (const loc of SUPPORTED_LOCALES) {
    alternates[loc] = loc === 'en' ? `${BASE_URL}${cleanPath}` : `${BASE_URL}/${loc}${cleanPath}`;
  }
  return alternates;
}

export interface MetadataOptions {
  title: string;
  description: string;
  path: string;
  locale?: string;
  type?: 'website' | 'article';
}

export function buildPageMetadata({
  title,
  description,
  path,
  locale = 'en',
  type = 'website',
}: MetadataOptions): Metadata {
  const canonical = buildCanonicalUrl(path, locale);
  const alternates = buildLanguageAlternates(path);
  const fullTitle = `${title} | Abra Travels`;

  return {
    title: fullTitle,
    description,
    alternates: {
      canonical,
      languages: alternates,
    },
    openGraph: {
      title: fullTitle,
      description,
      url: canonical,
      siteName: 'Abra Travels',
      type,
      locale: locale === 'en' ? 'en_IN' : `${locale}_IN`,
    },
    twitter: {
      card: 'summary_large_image',
      title: fullTitle,
      description,
    },
  };
}

/** Organization data for search engines. The phone is the one admin saved (none: no contact point). */
export function buildOrganizationJsonLd(phone = '') {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'Abra Travels',
    url: BASE_URL,
    logo: `${BASE_URL}/logo.png`,
    ...(phone
      ? {
          contactPoint: {
            '@type': 'ContactPoint',
            telephone: phone,
            contactType: 'customer service',
            areaServed: 'IN',
            availableLanguage: ['English', 'Telugu', 'Hindi', 'Tamil', 'Kannada', 'Malayalam', 'Marathi', 'Bengali'],
          },
        }
      : {}),
  };
}

export function buildWebSiteJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Abra Travels',
    url: BASE_URL,
    potentialAction: {
      '@type': 'SearchAction',
      target: `${BASE_URL}/search?from={from}&to={to}&date={date}`,
      'query-input': 'required name=from',
    },
  };
}

export function buildBreadcrumbJsonLd(items: { name: string; item: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: it.name,
      item: it.item.startsWith('http') ? it.item : `${BASE_URL}${it.item}`,
    })),
  };
}

export function buildFaqJsonLd(faqs: { question: string; answer: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: f.answer,
      },
    })),
  };
}

export function buildBusTripJsonLd({
  origin,
  destination,
  departureTime,
  busName,
  operatorName,
  pricePaise,
}: {
  origin: string;
  destination: string;
  departureTime: string;
  busName: string;
  operatorName: string;
  pricePaise: number;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BusTrip',
    busName,
    provider: {
      '@type': 'Organization',
      name: operatorName,
    },
    departureBusStop: {
      '@type': 'BusStop',
      name: origin,
    },
    arrivalBusStop: {
      '@type': 'BusStop',
      name: destination,
    },
    departureTime,
    offers: {
      '@type': 'Offer',
      price: (pricePaise / 100).toFixed(2),
      priceCurrency: 'INR',
      availability: 'https://schema.org/InStock',
    },
  };
}
