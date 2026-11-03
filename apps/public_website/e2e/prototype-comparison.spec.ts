import { test, expect } from '@playwright/test';

test.describe('Verify every page matches prototype structure and wording', () => {
  test('Home page renders hero, search form, banners, features, routes, offers, app banner, footer, cookie banner', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('h1')).toHaveText('Book bus tickets the easy way');
    await expect(page.locator('.sbox')).toBeVisible();
    await expect(page.locator('.sbox #from-city-select')).toBeVisible();
    await expect(page.locator('.sbox #to-city-select')).toBeVisible();
    await expect(page.locator('.sbox .swapb')).toBeVisible();
    await expect(page.locator('.g3 .ban')).toHaveCount(3);
    await expect(page.locator('text=Why travel with Abra')).toBeVisible();
    await expect(page.locator('.feat b:has-text("Verified operators")')).toBeVisible();
    await expect(page.locator('.feat b:has-text("Live tracking")')).toBeVisible();
    await expect(page.locator('.feat b:has-text("Women safety")')).toBeVisible();
    await expect(page.locator('.feat b:has-text("Easy refunds")')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Popular routes' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Offers' })).toBeVisible();
    await expect(page.locator('text=Get the Abra Travels app')).toBeVisible();
    await expect(page.locator('footer')).toContainText('Abra Travels Pvt Ltd');
    await expect(page.locator('.cookie')).toBeVisible();
  });

  test('Routes page renders route cards with distance, duration, and fares', async ({ page }) => {
    await page.goto('/routes');

    await expect(page.locator('h2')).toHaveText('Bus routes');
    await expect(page.locator('.lead')).toContainText('Every route served by verified Abra operators.');
    const routeCards = page.locator('.g3 .rt');
    expect(await routeCards.count()).toBeGreaterThan(0);
    await expect(routeCards.first()).toContainText('→');
  });

  test('Route landing page renders stats, next buses, boarding/dropping, and FAQs', async ({ page }) => {
    await page.goto('/bus-tickets/bengaluru-to-hyderabad');

    await expect(page.getByRole('heading', { name: 'Bengaluru to Hyderabad bus tickets' })).toBeVisible();
    await expect(page.locator('.g4 .c')).toHaveCount(4);
    await expect(page.locator('text=Boarding in Bengaluru')).toBeVisible();
    await expect(page.locator('text=Dropping in Hyderabad')).toBeVisible();
    await expect(page.locator('text=Questions about this route')).toBeVisible();
    await expect(page.locator('.faq')).toHaveCount(3);
  });

  test('City landing page renders popular routes and boarding points', async ({ page }) => {
    await page.goto('/bus-tickets/from-bengaluru');

    await expect(page.locator('h2')).toHaveText('Bus tickets from Bengaluru');
    await expect(page.locator('text=Major boarding points in Bengaluru')).toBeVisible();
    await expect(page.locator('.g3 .c')).toHaveCount(3);
  });

  test('Operator page renders operator profile and verified badge', async ({ page }) => {
    await page.goto('/operators/kaveri-express');

    await expect(page.locator('h2')).toHaveText('Kaveri Express');
    await expect(page.locator('text=Verified Partner')).toBeVisible();
    await expect(page.locator('text=About Kaveri Express')).toBeVisible();
    await expect(page.locator('text=Fleet amenities & safety features')).toBeVisible();
  });

  test('Offers page renders coupon cards with copy action', async ({ page }) => {
    await page.goto('/offers');

    await expect(page.locator('h2')).toHaveText('Offers');
    await expect(page.locator('.lead')).toContainText('Use these codes in the app at checkout.');
    await expect(page.locator('text=FIRST100')).toBeVisible();

    // Click copy button
    await page.click('button:has-text("Copy") >> nth=0');
    await expect(page.locator('.toast')).toContainText('Coupon code copied!');
  });

  test('Help centre renders categorized FAQs', async ({ page }) => {
    await page.goto('/help');

    await expect(page.locator('h2')).toHaveText('Help centre');
    await expect(page.locator('h3:has-text("Bookings")')).toBeVisible();
    await expect(page.locator('h3:has-text("Cancellations & Refunds")')).toBeVisible();
    await expect(page.locator('h3:has-text("Travel & Safety")')).toBeVisible();
    await expect(page.locator('h3:has-text("Payments")')).toBeVisible();
  });

  test('All policy and legal pages render', async ({ page }) => {
    for (const p of ['terms', 'privacy', 'refund', 'grievance', 'about']) {
      await page.goto(`/${p}`);
      await expect(page.locator('h2')).toBeVisible();
      await expect(page.locator('.legal')).toBeVisible();
    }
  });

  test('Track page searches PNR and displays live progress', async ({ page }) => {
    await page.goto('/track');

    await expect(page.locator('h2')).toHaveText('Track your bus');
    await page.fill('input[placeholder*="ABRK5001A"]', 'ABRK5001A');
    await page.click('button:has-text("Track")');

    await expect(page.locator('.st.g')).toContainText('IN_TRANSIT');
    await expect(page.locator('.map')).toBeVisible();
    await expect(page.locator('.pin.grn')).toContainText('KA-01-EQ-9021');
  });

  test('Shared journey page renders live track', async ({ page }) => {
    await page.goto('/track/share/journey123');

    await expect(page.locator('h2')).toContainText('Priya is sharing a bus journey with you');
    await expect(page.locator('.map')).toBeVisible();
    await expect(page.locator('.pin.grn')).toBeVisible();
  });

  test('Search page renders bus search results and app handover button', async ({ page }) => {
    await page.goto('/search?from=Bengaluru&to=Hyderabad');

    await expect(page.locator('h2')).toContainText('Bengaluru to Hyderabad buses');
    await expect(page.locator('text=Continue in Customer App →')).toBeVisible();
    await expect(page.locator('.bus')).toHaveCount(3);
  });

  test('Guides index and detail pages render correctly', async ({ page }) => {
    await page.goto('/guides');

    await expect(page.locator('h2')).toHaveText('Travel guides & tips');
    const cards = page.locator('article.card');
    await expect(cards).toHaveCount(3);
    await expect(cards.first()).toContainText('Bengaluru to Tirupati');

    await page.goto('/guides/bengaluru-to-tirupati-darshan-guide');
    await expect(page.locator('h1')).toHaveText('Bengaluru to Tirupati: Complete Temple Darshan & Bus Travel Guide');
    await expect(page.locator('text=By Abra Travel Editorial')).toBeVisible();
    await expect(page.locator('text=Related Bus Routes')).toBeVisible();
    await expect(page.locator('text=Bengaluru → Tirupati buses')).toBeVisible();
  });
});
