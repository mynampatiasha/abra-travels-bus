import { Metadata } from 'next';
import Link from 'next/link';
import { buildPageMetadata } from '../../lib/seo-metadata-builder';

// Linked from the Google Play Data safety form ("Delete account URL"). Static on purpose:
// it must open even when the API is down. Keep it in step with
// backend/src/modules/customers/customers_customer.service.ts (deleteAccount).
export const metadata: Metadata = buildPageMetadata({
  title: 'Delete your Abra Travels account',
  description: 'How to delete your Abra Travels account and which data is deleted or kept.',
  path: '/account-delete',
  locale: 'en',
});

export default function AccountDeletePage() {
  return (
    <section>
      <div className="w legal" style={{ maxWidth: '820px' }}>
        <div className="crumb">
          <Link href="/">Home</Link> / Delete your account
        </div>

        <h2>Delete your Abra Travels account</h2>
        <p>
          This page explains how to delete your account in the <strong>Abra Travels</strong> app (developer:
          Abra Group) and what happens to your data.
        </p>

        <h3>In the app</h3>
        <ol>
          <li>Open the Abra Travels app and sign in.</li>
          <li>
            Go to <strong>Profile</strong> and tap <strong>Delete account</strong>.
          </li>
          <li>
            Tap <strong>Delete My Account</strong> to confirm. Your account is deleted straight away and you are
            signed out on all devices.
          </li>
        </ol>

        <h3>Without the app</h3>
        <p>
          Send a request through our <Link href="/contact">contact form</Link> with the subject &quot;Delete my
          account&quot; and the mobile number of your account. We confirm the request with a code sent to that
          number and delete the account within 30 days.
        </p>

        <h3>Before you delete</h3>
        <p>
          An account cannot be deleted while it still has a booking to travel on. Cancel the booking or complete
          the trip first.
        </p>

        <h3>What is deleted</h3>
        <ul>
          <li>Your name, mobile number and email address</li>
          <li>Your password and the link to your Google or Apple sign-in</li>
          <li>All your signed-in devices are signed out, and all messages to you are turned off</li>
          <li>
            Your name, mobile number, email address and GST details are removed from your past bookings, and your
            contact details from the messages we sent you
          </li>
        </ul>

        <h3>What is kept</h3>
        <ul>
          <li>
            Past booking and payment records (amounts, PNR, seats, dates), without your personal details, for as
            long as the law requires for tax and accounting.
          </li>
          <li>A record that the account was deleted, without your personal details, for security.</li>
        </ul>

        <p>
          See our <Link href="/privacy">Privacy Policy</Link> for more about how we handle your data.
        </p>
      </div>
    </section>
  );
}
