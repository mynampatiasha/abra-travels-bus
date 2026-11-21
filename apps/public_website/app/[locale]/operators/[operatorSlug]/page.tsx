import { Metadata } from 'next';
import { OperatorView } from '../../../../views/operator-view';
import { LOCALES } from '../../../../lib/i18n';
import { buildPageMetadata } from '../../../../lib/seo-metadata-builder';

export const revalidate = 900;

export function generateStaticParams() {
  const operators = ['kaveri-express', 'godavari-lines', 'deccan-voyager', 'nilgiri-travels', 'sahyadri-coaches'];
  const params: { locale: string; operatorSlug: string }[] = [];

  for (const loc of LOCALES.filter((l) => l !== 'en')) {
    for (const op of operators) {
      params.push({ locale: loc, operatorSlug: op });
    }
  }
  return params;
}

interface PageProps {
  params: Promise<{ locale: string; operatorSlug: string }>;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const params = await props.params;
  const opName = params.operatorSlug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  return buildPageMetadata({
    title: `${opName} Bus Tickets & Schedules`,
    description: `Book ${opName} bus tickets on Abra Travels. Check passenger ratings, routes, bus amenities, and live GPS tracking status.`,
    path: `/operators/${params.operatorSlug}`,
    locale: params.locale,
  });
}

export default async function LocalizedOperatorPage(props: PageProps) {
  const params = await props.params;
  return <OperatorView slug={params.operatorSlug} locale={params.locale} />;
}
