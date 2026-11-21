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
import { fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { ApiClient } from '../lib/data/api/api-client';
import { installFakeApi } from './fake-api';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));

describe('Every page renders real API data', () => {
  beforeEach(() => {
    installFakeApi();
  });
  afterEach(() => vi.unstubAllGlobals());
  const api = new ApiClient();

  it('renders HomeView', async () => {
    render(await HomeView({ locale: 'en' }));
    expect(screen.getByText('Book bus tickets the easy way')).toBeInTheDocument();
    expect(screen.getByText('Vijayawada → Guntur')).toBeInTheDocument();
  });

  it('renders RouteView from /popular-routes/:slug and real trips', async () => {
    render(await RouteView({ fromSlug: 'vijayawada', toSlug: 'guntur', locale: 'en' }));
    expect(screen.getByText('Vijayawada to Guntur bus tickets')).toBeInTheDocument();
    expect(screen.getAllByText(/Benz Circle/).length).toBeGreaterThan(0);
  });

  it('RouteView is a 404 for a pair with no active route', async () => {
    await expect(RouteView({ fromSlug: 'nowhere', toSlug: 'else', locale: 'en' })).rejects.toThrow('NOT_FOUND');
  });

  it('renders CityView', async () => {
    render(await CityView({ citySlug: 'vijayawada', locale: 'en' }));
    expect(screen.getByText('Bus tickets from Vijayawada')).toBeInTheDocument();
  });

  it('renders OperatorView with counted numbers and no invented rating', async () => {
    render(await OperatorView({ slug: 'test-travels', locale: 'en' }));
    expect(screen.getAllByText(/Test Travels/).length).toBeGreaterThan(0);
    expect(screen.getByText(/3 buses · 2 active routes/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/★|reviews/);
  });

  it('renders OffersView', async () => {
    render(<OffersView offers={await api.offers()} />);
    expect(screen.getByText('WELCOME50')).toBeInTheDocument();
  });

  it('renders HelpView', async () => {
    render(await HelpView({ locale: 'en' }));
    expect(screen.getByText('Help centre')).toBeInTheDocument();
    expect(screen.getByText('How do I cancel?')).toBeInTheDocument();
  });

  it('renders ContactView with the saved phone', async () => {
    const contact = await api.contact();
    render(<ContactView contactInfo={contact} />);
    expect(screen.getByText('Contact us')).toBeInTheDocument();
    expect(screen.getAllByText(/040 1111 2222/).length).toBeGreaterThan(0);
  });

  it('renders PartnerView', async () => {
    render(<PartnerView cities={await api.cities()} />);
    expect(screen.getByText('Partner with Abra Travels')).toBeInTheDocument();
  });

  it('renders LegalView for each policy key', async () => {
    for (const key of ['terms', 'privacy', 'refund', 'grievance', 'about'] as const) {
      const { unmount } = render(await LegalView({ pageKey: key, locale: 'en' }));
      expect(screen.getAllByText(`Page ${key}`).length).toBeGreaterThan(0);
      unmount();
    }
  });

  it('TrackView asks for the PNR and the phone, and shows the real trip', async () => {
    render(<TrackView />);
    fireEvent.change(screen.getByLabelText('PNR'), { target: { value: 'pnr12345' } });
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '9876543210' } });
    fireEvent.click(screen.getByRole('button', { name: /Track/ }));
    await waitFor(() => expect(screen.getByText('Vijayawada to Guntur')).toBeInTheDocument());
    expect(screen.getByText(/Open the bus position on a map/)).toBeInTheDocument();
  });

  it('TrackView says plainly when the PNR and phone do not match', async () => {
    render(<TrackView />);
    fireEvent.change(screen.getByLabelText('PNR'), { target: { value: 'PNR12345' } });
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '9000000000' } });
    fireEvent.click(screen.getByRole('button', { name: /Track/ }));
    await waitFor(() => expect(screen.getByText('We could not find a trip for this PNR and phone number.')).toBeInTheDocument());
  });

  it('SharedJourneyView shows the live shared trip, and the plain message when it ended', async () => {
    const { unmount } = render(await SharedJourneyView({ token: 'live-token' }));
    expect(screen.getByText('A bus journey shared with you')).toBeInTheDocument();
    expect(screen.getByText(/AP 16 AB 1234/)).toBeInTheDocument();
    unmount();
    render(await SharedJourneyView({ token: 'old-token' }));
    expect(screen.getByText('This trip sharing link has expired or was revoked.')).toBeInTheDocument();
  });

  it('renders SearchView with real trips', async () => {
    render(await SearchView({ from: 'Vijayawada', to: 'Guntur', date: '2026-11-20' }));
    expect(screen.getByText('Vijayawada to Guntur buses')).toBeInTheDocument();
    expect(screen.getByText(/1 buses found/)).toBeInTheDocument();
  });

  it('renders RoutesListView', async () => {
    render(await RoutesListView({ locale: 'en' }));
    expect(screen.getByText('Bus routes')).toBeInTheDocument();
  });

  it('renders GuidesListView and GuideDetailView', async () => {
    const { unmount } = render(await GuidesListView({ locale: 'en' }));
    expect(screen.getByText('Travel guides & tips')).toBeInTheDocument();
    unmount();
    render(await GuideDetailView({ slug: 'first-trip-guide', locale: 'en' }));
    expect(screen.getAllByText('Your first bus trip with Abra').length).toBeGreaterThan(0);
  });
});

describe('Pages with nothing published yet', () => {
  beforeEach(() => {
    installFakeApi({ empty: true });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('home, routes, help and search show no invented routes, trips, phone numbers or GSTIN', async () => {
    for (const view of [await HomeView({ locale: 'en' }), await RoutesListView({ locale: 'en' }), await HelpView({ locale: 'en' }), await SearchView({ from: 'Vijayawada', to: 'Guntur' })]) {
      const { unmount } = render(view);
      const text = document.body.textContent ?? '';
      expect(text).not.toMatch(/Bengaluru|Hyderabad|Kaveri|\+91|GSTIN|FIRST100/);
      unmount();
    }
  });

  it('an unpublished policy page and an unknown operator are a 404', async () => {
    await expect(LegalView({ pageKey: 'terms', locale: 'en' })).rejects.toThrow('NOT_FOUND');
    await expect(OperatorView({ slug: 'test-travels', locale: 'en' })).rejects.toThrow('NOT_FOUND');
  });
});
