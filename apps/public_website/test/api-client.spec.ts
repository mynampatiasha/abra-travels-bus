import { describe, it, expect } from 'vitest';
import { getPublicApiClient } from '../lib/abra-public-api-client';
import { ApiClient } from '../lib/data/api/api-client';

describe('AbraPublicApi client implementations (Stage 2: Real Data)', () => {
  it('ApiClient returns real data with complete field shapes', async () => {
    const client = getPublicApiClient();
    const cities = await client.cities();
    expect(cities.length).toBeGreaterThan(0);
    expect(cities[0]).toHaveProperty('id');
    expect(cities[0]).toHaveProperty('name');
    expect(cities[0]).toHaveProperty('state');
    expect(cities[0]).toHaveProperty('slug');

    const popular = await client.popularRoutes();
    expect(popular.length).toBeGreaterThan(0);
    expect(typeof popular[0]?.minFarePaise).toBe('number');
    expect((popular[0]?.minFarePaise ?? 0) % 1).toBe(0); // integer paise

    const banners = await client.banners();
    expect(banners.length).toBeGreaterThan(0);
    expect(banners[0]).toHaveProperty('title');
    expect(banners[0]).toHaveProperty('colourStyle');

    const offers = await client.offers();
    expect(offers.length).toBeGreaterThan(0);
    expect(offers[0]).toHaveProperty('code');
    expect(offers[0]).toHaveProperty('validTill');

    const faqs = await client.faqs();
    expect(faqs.length).toBeGreaterThan(0);
    expect(faqs[0]).toHaveProperty('category');
    expect(faqs[0]).toHaveProperty('question');

    const contact = await client.contact();
    expect(contact).toHaveProperty('phone');
    expect(contact).toHaveProperty('email');

    const guides = await client.guides();
    expect(guides.length).toBeGreaterThanOrEqual(3);
    expect(guides[0]).toHaveProperty('slug');
    expect(guides[0]).toHaveProperty('title');
    expect(guides[0]).toHaveProperty('content');

    const singleGuide = await client.guide(guides[0]!.slug);
    expect(singleGuide).not.toBeNull();
    expect(singleGuide?.slug).toBe(guides[0]!.slug);

    const nonExistent = await client.guide('non-existent-slug');
    expect(nonExistent).toBeNull();
  });

  it('submits contact message and returns success', async () => {
    const client = getPublicApiClient();
    const res = await client.sendContactMessage({
      name: 'Valid Name',
      mobile: '9876543210',
      message: 'This is a detailed message for support',
    });
    expect(res.success).toBe(true);
    expect(res.message).toBeDefined();
  });

  it('submits partner enquiry and returns success', async () => {
    const client = getPublicApiClient();
    const res = await client.sendPartnerEnquiry({
      companyName: 'ABC Travels',
      ownerName: 'Owner Name',
      email: 'owner@example.com',
      mobile: '9876543210',
      city: 'Hyderabad',
      fleetSize: 5,
    });
    expect(res.success).toBe(true);
    expect(res.message).toBeDefined();
  });

  it('ApiClient methods query successfully without throwing unhandled exceptions', async () => {
    const api = new ApiClient();
    const cities = await api.cities();
    expect(cities.length).toBeGreaterThan(0);
    const routes = await api.popularRoutes();
    expect(routes.length).toBeGreaterThan(0);
    const terms = await api.contentPage('terms');
    expect(terms).not.toBeNull();
    expect(terms?.body).toContain('1. Platform Scope');
  });
});
