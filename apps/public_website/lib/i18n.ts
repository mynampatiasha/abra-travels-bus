import en from '../messages/en.json';
import te from '../messages/te.json';
import hi from '../messages/hi.json';
import kn from '../messages/kn.json';
import ta from '../messages/ta.json';
import ml from '../messages/ml.json';
import mr from '../messages/mr.json';
import bn from '../messages/bn.json';

export const LOCALES = ['en', 'kn', 'te', 'hi', 'ta', 'ml', 'mr', 'bn'] as const;
export type Locale = (typeof LOCALES)[number];

export const LANGUAGE_OPTIONS: { code: Locale; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'te', label: 'Telugu (తెలుగు)' },
  { code: 'hi', label: 'Hindi (हिन्दी)' },
  { code: 'kn', label: 'Kannada (ಕನ್ನಡ)' },
  { code: 'ta', label: 'Tamil (தமிழ்)' },
  { code: 'ml', label: 'Malayalam (മലയാളം)' },
  { code: 'mr', label: 'Marathi (मराठी)' },
  { code: 'bn', label: 'Bengali (বাংলা)' },
];

const dictionaries: Record<Locale, typeof en> = {
  en,
  te,
  hi,
  kn,
  ta,
  ml,
  mr,
  bn,
};

export function getDictionary(locale?: string): typeof en {
  if (locale && locale in dictionaries) {
    return dictionaries[locale as Locale];
  }
  return dictionaries.en;
}

export function isValidLocale(locale: string): locale is Locale {
  return LOCALES.includes(locale as Locale);
}
