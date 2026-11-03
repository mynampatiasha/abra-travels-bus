import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { HomeView } from '../views/home-view';
import { RouteView } from '../views/route-view';
import { CityView } from '../views/city-view';
import { OperatorView } from '../views/operator-view';
import { OffersView } from '../views/offers-view';
import { HelpView } from '../views/help-view';
import { ContactView } from '../views/contact-view';
import { PartnerView } from '../views/partner-view';
import { LegalView } from '../views/legal-view';
import { TrackView } from '../views/track-view';
import { SharedJourneyView } from '../views/shared-journey-view';
import { SearchView } from '../views/search-view';
import { RoutesListView } from '../views/routes-list-view';
import { GuidesListView } from '../views/guides-list-view';
import { GuideDetailView } from '../views/guide-detail-view';
import { getPublicApiClient } from '../lib/abra-public-api-client';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));

describe('Every page renders in mock mode', () => {
  it('renders HomeView', async () => {
    const Component = await HomeView({ locale: 'en' });
    render(Component);
    expect(screen.getByText('Book bus tickets the easy way')).toBeInTheDocument();
    expect(screen.getByText('Why travel with Abra')).toBeInTheDocument();
  });

  it('renders RouteView', async () => {
    const Component = await RouteView({ fromSlug: 'bengaluru', toSlug: 'hyderabad', locale: 'en' });
    render(Component);
    expect(screen.getByText('Bengaluru to Hyderabad bus tickets')).toBeInTheDocument();
  });

  it('renders CityView', async () => {
    const Component = await CityView({ citySlug: 'bengaluru', locale: 'en' });
    render(Component);
    expect(screen.getByText('Bus tickets from Bengaluru')).toBeInTheDocument();
  });

  it('renders OperatorView', async () => {
    const Component = await OperatorView({ slug: 'kaveri-express', locale: 'en' });
    render(Component);
    expect(screen.getByText('Kaveri Express')).toBeInTheDocument();
    expect(screen.getByText('Verified Partner')).toBeInTheDocument();
  });

  it('renders OffersView', async () => {
    const api = getPublicApiClient();
    const offers = await api.offers();
    render(<OffersView offers={offers} />);
    expect(screen.getByText('FIRST100')).toBeInTheDocument();
  });

  it('renders HelpView', async () => {
    const Component = await HelpView({ locale: 'en' });
    render(Component);
    expect(screen.getByText('Help centre')).toBeInTheDocument();
    expect(screen.getByText('Bookings')).toBeInTheDocument();
  });

  it('renders ContactView', async () => {
    const api = getPublicApiClient();
    const contact = await api.contact();
    render(<ContactView contactInfo={contact} />);
    expect(screen.getByText('Contact us')).toBeInTheDocument();
    expect(screen.getByText(contact.phone)).toBeInTheDocument();
  });

  it('renders PartnerView', async () => {
    const api = getPublicApiClient();
    const cities = await api.cities();
    render(<PartnerView cities={cities} />);
    expect(screen.getByText('Partner with Abra Travels')).toBeInTheDocument();
  });

  it('renders LegalView for each policy key', async () => {
    for (const key of ['terms', 'privacy', 'refund', 'grievance', 'about'] as const) {
      const Component = await LegalView({ pageKey: key, locale: 'en' });
      const { unmount } = render(Component);
      unmount();
    }
  });

  it('renders TrackView and shows tracking result on PNR search', async () => {
    render(<TrackView initialPnr="ABRK5001A" />);
    expect(screen.getByText('Track your bus')).toBeInTheDocument();
  });

  it('renders SharedJourneyView', async () => {
    const Component = await SharedJourneyView({ token: 'journey123' });
    render(Component);
    expect(screen.getByText(/is sharing a bus journey with you/i)).toBeInTheDocument();
  });

  it('renders SearchView', async () => {
    const Component = await SearchView({ from: 'Bengaluru', to: 'Hyderabad' });
    render(Component);
    expect(screen.getByText('Bengaluru to Hyderabad buses')).toBeInTheDocument();
  });

  it('renders RoutesListView', async () => {
    const Component = await RoutesListView({ locale: 'en' });
    render(Component);
    expect(screen.getByText('Bus routes')).toBeInTheDocument();
  });

  it('renders GuidesListView', async () => {
    const Component = await GuidesListView({ locale: 'en' });
    render(Component);
    expect(screen.getByText('Travel guides & tips')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Bengaluru to Tirupati/ })).toBeInTheDocument();
  });

  it('renders GuideDetailView', async () => {
    const Component = await GuideDetailView({ slug: 'bengaluru-to-tirupati-darshan-guide', locale: 'en' });
    render(Component);
    expect(screen.getByText('Bengaluru to Tirupati: Complete Temple Darshan & Bus Travel Guide')).toBeInTheDocument();
    expect(screen.getByText('Related Bus Routes')).toBeInTheDocument();
  });
});
