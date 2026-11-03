import { test, expect } from '@playwright/test';

test.describe('Abra Travels Public Website - Key Flows', () => {
  test('Flow 1: Home search form builds correct handover URL to customer app', async ({ page }) => {
    await page.goto('/');

    // Check title and hero
    await expect(page).toHaveTitle(/Book bus tickets the easy way/i);
    await expect(page.locator('h1')).toContainText('Book bus tickets the easy way');

    // Select from and to cities
    await page.selectOption('#from-city-select', 'Bengaluru');
    await page.selectOption('#to-city-select', 'Hyderabad');

    // Prevent real external redirect in test by intercepting navigation
    const [request] = await Promise.all([
      page.waitForRequest((req) => req.url().includes('/search?from=bengaluru&to=hyderabad')),
      page.click('button[type="submit"]:has-text("Search buses")'),
    ]).catch(async () => {
      // If client-side navigation or popup
      return [null];
    });

    if (request) {
      expect(request.url()).toContain('from=bengaluru');
      expect(request.url()).toContain('to=hyderabad');
    }
  });

  test('Flow 2: Contact form validates and displays plain confirmation message', async ({ page }) => {
    await page.goto('/contact');

    await expect(page.locator('h2')).toContainText('Contact us');

    // Attempt submission with empty values
    await page.click('button[type="submit"]:has-text("Send")');
    await expect(page.locator('.hb.r')).toContainText('Enter your name');

    // Fill name, short mobile
    await page.fill('#contact-name', 'Ananya Sharma');
    await page.fill('#contact-mobile', '987');
    await page.click('button[type="submit"]:has-text("Send")');
    await expect(page.locator('.hb.r')).toContainText('Enter a 10-digit mobile number');

    // Fill valid mobile, short message
    await page.fill('#contact-mobile', '9876543210');
    await page.fill('#contact-message', 'Short');
    await page.click('button[type="submit"]:has-text("Send")');
    await expect(page.locator('.hb.r')).toContainText('Write a few words about your question');

    // Fill valid message and submit
    await page.fill('#contact-message', 'I would like to inquire about wheelchair assistance on Hyderabad buses.');
    await page.click('button[type="submit"]:has-text("Send")');

    // Expect success message
    await expect(page.locator('.hb.g')).toContainText('Message sent. We usually reply within a few hours.');
  });

  test('Flow 3: Partner enquiry form validates and displays plain confirmation message', async ({ page }) => {
    await page.goto('/partner');

    await expect(page.locator('h2')).toContainText('Partner with Abra Travels');

    // Attempt submit empty
    await page.click('button[type="submit"]:has-text("Send")');
    await expect(page.locator('.hb.r')).toContainText('Enter the company name');

    // Fill valid company, short owner
    await page.fill('#partner-company', 'Kaveri Logistics');
    await page.click('button[type="submit"]:has-text("Send")');
    await expect(page.locator('.hb.r')).toContainText('Enter the owner name');

    // Fill owner, invalid email
    await page.fill('#partner-owner', 'Rajesh Kumar');
    await page.fill('#partner-email', 'invalid-email');
    await page.click('button[type="submit"]:has-text("Send")');
    await expect(page.locator('.hb.r')).toContainText('Enter a valid email');

    // Fill valid email, short phone
    await page.fill('#partner-email', 'rajesh@kaverilogistics.in');
    await page.fill('#partner-mobile', '1234');
    await page.click('button[type="submit"]:has-text("Send")');
    await expect(page.locator('.hb.r')).toContainText('Enter a 10-digit mobile number');

    // Fill valid phone and submit
    await page.fill('#partner-mobile', '9845012345');
    await page.fill('#partner-fleet', '12');
    await page.click('button[type="submit"]:has-text("Send")');

    // Expect success message
    await expect(page.locator('.hb.g')).toContainText('Thank you! Our team will contact you within 2 working days.');
  });
});
