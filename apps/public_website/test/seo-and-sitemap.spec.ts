import { describe, it, expect } from 'vitest';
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
  it('sitemap generates full route list with localized paths', async () => {
    const items = await sitemap();
    expect(items.length).toBeGreaterThan(50);

    const urls = items.map((i) => i.url);
    // Home URL
    expect(urls).toContain('https://abratravels.in');
    // Popular route URL
    expect(urls).toContain('https://abratravels.in/bus-tickets/bengaluru-to-hyderabad');
    // Localized route URL
    expect(urls).toContain('https://abratravels.in/te/bus-tickets/bengaluru-to-hyderabad');
    // City landing URL
    expect(urls).toContain('https://abratravels.in/bus-tickets/from-bengaluru');
    // Operator URL
    expect(urls).toContain('https://abratravels.in/operators/kaveri-express');
    // Guides index and detail URLs
    expect(urls).toContain('https://abratravels.in/guides');
    expect(urls).toContain('https://abratravels.in/guides/bengaluru-to-tirupati-darshan-guide');
    expect(urls).toContain('https://abratravels.in/te/guides/bengaluru-to-tirupati-darshan-guide');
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
