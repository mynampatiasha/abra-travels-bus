import { Metadata } from 'next';
import { OperatorView } from '../../../views/operator-view';
import { buildPageMetadata } from '../../../lib/seo-metadata-builder';

export const revalidate = 900;

export function generateStaticParams() {
  const operators = ['kaveri-express', 'godavari-lines', 'deccan-voyager', 'nilgiri-travels', 'sahyadri-coaches'];
  return operators.map((operatorSlug) => ({ operatorSlug }));
}

interface PageProps {
  params: { operatorSlug: string };
}

export function generateMetadata({ params }: PageProps): Metadata {
  const opName = params.operatorSlug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

  return buildPageMetadata({
    title: `${opName} Bus Tickets & Schedules`,
    description: `Book ${opName} bus tickets on Abra Travels. Check passenger ratings, routes, bus amenities, and live GPS tracking status.`,
    path: `/operators/${params.operatorSlug}`,
    locale: 'en',
  });
}

export default function OperatorPage({ params }: PageProps) {
  return <OperatorView slug={params.operatorSlug} locale="en" />;
}
