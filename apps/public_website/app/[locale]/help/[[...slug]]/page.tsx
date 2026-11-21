import { Metadata } from 'next';
import { HelpView } from '../../../../views/help-view';
import { LOCALES } from '../../../../lib/i18n';
import { buildPageMetadata } from '../../../../lib/seo-metadata-builder';

export const revalidate = 900;

export function generateStaticParams() {
  return LOCALES.filter((l) => l !== 'en').map((locale) => ({ locale }));
}

interface PageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const params = await props.params;
  return buildPageMetadata({
    title: 'Help Centre & FAQs',
    description:
      'Find quick answers regarding bus bookings, cancellations, refund timelines, payment security, and live tracking on Abra Travels.',
    path: '/help',
    locale: params.locale,
  });
}

export default async function LocalizedHelpPage(props: PageProps) {
  const params = await props.params;
  return <HelpView locale={params.locale} />;
}
