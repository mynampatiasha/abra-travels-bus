import { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { GuideDetailView } from '../../../views/guide-detail-view';
import { getPublicApiClient } from '../../../lib/abra-public-api-client';
import { buildPageMetadata } from '../../../lib/seo-metadata-builder';

export const revalidate = 900;

export async function generateStaticParams() {
  const api = getPublicApiClient();
  const guides = await api.guides();
  return guides.map((g) => ({ slug: g.slug }));
}

interface PageProps {
  params: Promise<{ slug: string }>;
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
      locale: 'en',
    });
  }

  return buildPageMetadata({
    title: guide.title,
    description: guide.summary,
    path: `/guides/${guide.slug}`,
    locale: 'en',
    type: 'article',
  });
}

export default async function GuidePage(props: PageProps) {
  const params = await props.params;
  const api = getPublicApiClient();
  const guide = await api.guide(params.slug);

  if (!guide) {
    notFound();
  }

  return <GuideDetailView slug={params.slug} locale="en" />;
}
