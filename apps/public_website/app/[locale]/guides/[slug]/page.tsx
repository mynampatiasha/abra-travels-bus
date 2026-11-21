import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { GuideDetailView } from '../../../../views/guide-detail-view';
import { getPublicApiClient } from '../../../../lib/abra-public-api-client';
import { LOCALES } from '../../../../lib/i18n';
import { buildPageMetadata } from '../../../../lib/seo-metadata-builder';

export const revalidate = 900;

export async function generateStaticParams() {
  const api = getPublicApiClient();
  const guides = await api.guides();
  const params: { locale: string; slug: string }[] = [];

  for (const loc of LOCALES.filter((l) => l !== 'en')) {
    for (const g of guides) {
      params.push({ locale: loc, slug: g.slug });
    }
  }
  return params;
}

interface PageProps {
  params: Promise<{ locale: string; slug: string }>;
}

export async function generateMetadata(props: PageProps): Promise<Metadata> {
  const params = await props.params;
  const api = getPublicApiClient();
  const guide = await api.guide(params.slug);

  if (!guide) {
    return buildPageMetadata({
      title: 'Travel Guide Not Found',
      description: 'The requested travel guide could not be found.',
      path: `/guides/${params.slug}`,
      locale: params.locale,
    });
  }

  return buildPageMetadata({
    title: guide.title,
    description: guide.summary,
    path: `/guides/${guide.slug}`,
    locale: params.locale,
    type: 'article',
  });
}

export default async function LocalizedGuidePage(props: PageProps) {
  const params = await props.params;
  const api = getPublicApiClient();
  const guide = await api.guide(params.slug);

  if (!guide) {
    notFound();
  }

  return <GuideDetailView slug={params.slug} locale={params.locale} />;
}
