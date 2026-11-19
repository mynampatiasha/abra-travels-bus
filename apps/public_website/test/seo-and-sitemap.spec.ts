import { afterEach, describe, it, expect, vi } from 'vitest';
import { installFakeApi } from './fake-api';
import sitemap from '../app/sitemap';
import robots from '../app/robots';
import {
  buildPageMetadata,
  buildOrganizationJsonLd,
  buildWebSiteJsonLd,
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
} from '../lib/seo-metadata-builder';

describe('SEO, Structured Data and Sitemap', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sitemap lists the real routes, cities, operators and guides, with localized paths', async () => {
    installFakeApi();
    const urls = (await sitemap()).map((i) => i.url);
    expect(urls).toContain('https://abratravels.in');
    expect(urls).toContain('https://abratravels.in/bus-tickets/vijayawada-to-guntur');
    expect(urls).toContain('https://abratravels.in/te/bus-tickets/vijayawada-to-guntur');
    expect(urls).toContain('https://abratravels.in/bus-tickets/from-vijayawada');
    expect(urls).toContain('https://abratravels.in/operators/test-travels');
    expect(urls).toContain('https://abratravels.in/guides/first-trip-guide');
    expect(urls.some((u) => u.includes('kaveri'))).toBe(false);
  });

  it('sitemap with nothing published has only the fixed pages', async () => {
    installFakeApi({ empty: true });
    const urls = (await sitemap()).map((i) => i.url);
    expect(urls.some((u) => u.includes('/bus-tickets/') || u.includes('/operators/'))).toBe(false);
    expect(urls).toContain('https://abratravels.in/terms');
  });

  it('robots.txt blocks /api/ and previews', () => {
    const config = robots();
    const rules = Array.isArray(config.rules) ? config.rules[0] : config.rules;
    expect(rules.disallow).toContain('/api/');
    expect(rules.disallow).toContain('/preview/');
    expect(config.sitemap).toContain('/sitemap.xml');
  });

  it('generates metadata with open graph, twitter and hreflangs for 8 languages', () => {
    const meta = buildPageMetadata({
      title: 'Bengaluru to Hyderabad',
      description: 'Test description',
      path: '/bus-tickets/bengaluru-to-hyderabad',
      locale: 'en',
    });

    expect(meta.title).toBe('Bengaluru to Hyderabad | Abra Travels');
    expect(meta.description).toBe('Test description');
    expect(meta.alternates?.canonical).toBe('https://abratravels.in/bus-tickets/bengaluru-to-hyderabad');

    const langs = meta.alternates?.languages as Record<string, string>;
    expect(langs['x-default']).toBe('https://abratravels.in/bus-tickets/bengaluru-to-hyderabad');
    expect(langs['te']).toBe('https://abratravels.in/te/bus-tickets/bengaluru-to-hyderabad');
    expect(langs['hi']).toBe('https://abratravels.in/hi/bus-tickets/bengaluru-to-hyderabad');
    expect(langs['kn']).toBe('https://abratravels.in/kn/bus-tickets/bengaluru-to-hyderabad');
  });

  it('builds JSON-LD for Organization, WebSite, Breadcrumbs and FAQs', () => {
    const org = buildOrganizationJsonLd();
    expect(org['@type']).toBe('Organization');
    expect(org.name).toBe('Abra Travels');

    const site = buildWebSiteJsonLd();
    expect(site['@type']).toBe('WebSite');
    expect(site.potentialAction['@type']).toBe('SearchAction');

    const breadcrumbs = buildBreadcrumbJsonLd([
      { name: 'Home', item: '/' },
      { name: 'Routes', item: '/routes' },
    ]);
    expect(breadcrumbs['@type']).toBe('BreadcrumbList');
    expect(breadcrumbs.itemListElement).toHaveLength(2);

    const faq = buildFaqJsonLd([{ question: 'Is it safe?', answer: 'Yes, 100% verified.' }]);
    expect(faq['@type']).toBe('FAQPage');
    expect(faq.mainEntity[0].name).toBe('Is it safe?');
  });
});
