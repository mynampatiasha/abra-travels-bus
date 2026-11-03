import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { Header } from '../components/header';
import { Footer } from '../components/footer';
import { CookieBanner } from '../components/cookie-banner';
import { getPublicApiClient } from '../lib/abra-public-api-client';

const inter = Inter({ subsets: ['latin'], weight: ['400', '600', '800'] });

export const metadata: Metadata = {
  title: 'Abra Travels: book bus tickets online',
  description:
    'Book bus tickets between cities in South India. Compare operators, timings and fares, and track your bus live.',
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const api = getPublicApiClient();
  let contact = undefined;
  try {
    contact = await api.contact();
  } catch {
    // fallback if api error
  }

  return (
    <html lang="en">
      <body className={inter.className}>
        <Header locale="en" />
        <main>{children}</main>
        <Footer locale="en" contact={contact} />
        <CookieBanner locale="en" />
      </body>
    </html>
  );
}
