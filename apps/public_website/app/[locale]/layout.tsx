import { notFound } from 'next/navigation';
import { type ReactNode } from 'react';
import { LOCALES } from '../../lib/i18n';

/**
 * Only real language prefixes (/te, /hi, ...) open the translated pages. Any other first path part
 * (for example /nope) used to fall into this segment and render the home page with status 200; it
 * now answers 404. English has no prefix.
 */
export default async function LocaleLayout(props: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  if (locale === 'en' || !(LOCALES as readonly string[]).includes(locale)) notFound();
  return props.children;
}
