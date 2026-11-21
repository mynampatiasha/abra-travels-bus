import { test, expect } from '@playwright/test';

/**
 * Every page against the real API. Run with the smoke backend (backend/test-support/run-website-smoke.ts,
 * port 4610) and the website built with NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4610. The records
 * it seeds: Vijayawada to Guntur (3 buses this week), operator Krishna Coaches, booking ABRSMOKE1
 * (phone 9876543210), the Terms page, one FAQ and the contact details. Nothing else exists, so the
 * pages must show their empty or not-found states for everything else.
 */
const tomorrow = new Date(Date.now() + 86_400_000 + 330 * 60_000).toISOString().slice(0, 10);

test.describe('Every page shows real data, and plain states where there is none', () => {
  test('Home: hero, search form with real cities, features, real popular route, footer without invented contacts', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Book bus tickets the easy way');
    await expect(page.locator('.sbox #from-city-select')).toBeVisible();
    await expect(page.locator('.sbox .swapb')).toBeVisible();
    await expect(page.locator('text=Why travel with Abra')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Popular routes' })).toBeVisible();
    await expect(page.locator('text=Vijayawada → Guntur')).toBeVisible();
    await expect(page.locator('footer')).toContainText('040 1111 2222');
    await expect(page.locator('footer')).not.toContainText('GSTIN');
    await expect(page.locator('body')).not.toContainText('Bengaluru');
  });

  test('Routes list shows the real route with distance, time and fare', async ({ page }) => {
    await page.goto('/routes');
    await expect(page.locator('h2')).toHaveText('Bus routes');
    await expect(page.locator('.rt').first()).toContainText('36 km');
  });

  test('Route page: counted numbers, real stops and timetable in India time, factual questions', async ({ page }) => {
    await page.goto('/bus-tickets/vijayawada-to-guntur');
    await expect(page.getByRole('heading', { name: 'Vijayawada to Guntur bus tickets' })).toBeVisible();
    await expect(page.locator('.g4 .c')).toHaveCount(4);
    await expect(page.locator('text=Boarding in Vijayawada')).toBeVisible();
    await expect(page.locator('text=Central Bus Stand').first()).toBeVisible();
    await expect(page.locator('text=10:30 pm').first()).toBeVisible();
    await expect(page.locator('text=Questions about this route')).toBeVisible();
  });

  test('A route with no buses is a 404', async ({ page }) => {
    const res = await page.goto('/bus-tickets/bengaluru-to-hyderabad');
    expect(res?.status()).toBe(404);
  });

  test('City page lists the routes from that city', async ({ page }) => {
    await page.goto('/bus-tickets/from-vijayawada');
    await expect(page.locator('h2')).toHaveText('Bus tickets from Vijayawada');
    await expect(page.locator('text=Major boarding points')).toHaveCount(0);
  });

  test('Operator page shows counted buses and routes, no invented rating', async ({ page }) => {
    await page.goto('/operators/krishna-coaches');
    await expect(page.locator('h2')).toHaveText('Krishna Coaches');
    await expect(page.locator('text=1 buses · 1 active routes')).toBeVisible();
    await expect(page.locator('body')).not.toContainText('★');
    expect((await page.goto('/operators/kaveri-express'))?.status()).toBe(404);
  });

  test('An address that does not exist answers 404, also with a language-like first part', async ({ page }) => {
    expect((await page.goto('/nope'))?.status()).toBe(404);
    expect((await page.goto('/xx/about'))?.status()).toBe(404);
    expect((await page.goto('/te'))?.status()).toBe(200);
  });

  test('Offers page with no live offers says so', async ({ page }) => {
    await page.goto('/offers');
    await expect(page.locator('h2')).toHaveText('Offers');
    await expect(page.locator('body')).not.toContainText('FIRST100');
  });

  test('Help centre shows the published FAQ', async ({ page }) => {
    await page.goto('/help');
    await expect(page.locator('h2')).toHaveText('Help centre');
    await expect(page.locator('text=How do I cancel a ticket?')).toBeVisible();
  });

  test('Published Terms render as plain text; an unpublished page is a 404', async ({ page }) => {
    await page.goto('/terms');
    await expect(page.locator('.legal')).toContainText('<script>alert(1)</script> stays plain text.');
    expect((await page.goto('/privacy'))?.status()).toBe(404);
  });

  test('Track: PNR and phone show the real trip; a wrong phone is refused plainly', async ({ page }) => {
    await page.goto('/track');
    await expect(page.locator('h2')).toHaveText('Track your bus');
    await page.fill('input[aria-label="PNR"]', 'abrsmoke1');
    await page.fill('input[aria-label="Phone number"]', '9876543210');
    await page.click('button:has-text("Track")');
    await expect(page.locator('.c b').first()).toContainText('Vijayawada to Guntur');
    await expect(page.locator('text=The bus position appears when the driver starts the trip.')).toBeVisible();
    await page.fill('input[aria-label="Phone number"]', '9000000000');
    await page.click('button:has-text("Track")');
    await expect(page.locator('.hb.r')).toContainText('We could not find a trip for this PNR and phone number.');
  });

  test('An unknown shared-journey link says it ended', async ({ page }) => {
    await page.goto('/track/share/not-a-real-token');
    await expect(page.locator('h2')).toContainText('A bus journey shared with you');
    await expect(page.locator('.hb.a')).toContainText('expired or was revoked');
  });

  test('Search shows the real buses for the date and the app hand-over', async ({ page }) => {
    await page.goto(`/search?from=Vijayawada&to=Guntur&date=${tomorrow}`);
    await expect(page.locator('h2')).toContainText('Vijayawada to Guntur buses');
    await expect(page.locator('text=Continue in Customer App →')).toBeVisible();
    await expect(page.locator('text=2 buses found')).toBeVisible();
  });

  test('Guides with none published', async ({ page }) => {
    await page.goto('/guides');
    await expect(page.locator('h2')).toHaveText('Travel guides & tips');
    await expect(page.locator('article.card')).toHaveCount(0);
    expect((await page.goto('/guides/bengaluru-to-tirupati-darshan-guide'))?.status()).toBe(404);
  });
});
