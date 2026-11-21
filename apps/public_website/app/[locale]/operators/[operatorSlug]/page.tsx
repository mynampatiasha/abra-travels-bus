import { Metadata } from 'next';
import { OperatorView } from '../../../../views/operator-view';
import { LOCALES } from '../../../../lib/i18n';
import { buildPageMetadata } from '../../../../lib/seo-metadata-builder';
import { getPublicApiClient } from '../../../../lib/abra-public-api-client';

export const revalidate = 900;

/** Real operators only (rule R7): the list comes from the backend; nothing when it cannot be reached. */
export async function generateStaticParams() {
  const operators = await getPublicApiClient().operators().catch(() => []);
  const params: { locale: string; operatorSlug: string }[] = [];
  for (const loc of LOCALES.filter((l) => l !== 'en')) {
    for (const op of operators) {
      params.push({ locale: loc, operatorSlug: op.slug });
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
