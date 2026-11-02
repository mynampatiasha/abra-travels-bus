/*
 * Starter text for the Terms and Conditions and the Privacy Policy, so that the links in the apps
 * open a real page from the first day. It is written from how Abra Travels works today (booking
 * platform, operators run the buses, Razorpay payments, refund slabs set by Abra, WhatsApp and
 * email messages, live tracking and SOS). It is NOT legal advice: a lawyer must read it before launch,
 * and staff can change it at any time in the admin app (Content, Pages).
 *
 * A page is a title and paragraphs separated by one empty line. A short line on its own is a heading.
 */

export interface DefaultContentPage {
  key: 'terms' | 'privacy';
  title: string;
  body: string;
}

const TERMS = `These terms apply when you use the Abra Travels app or website to search for and book bus tickets. By creating an account or booking a ticket you agree to them. Please read them with the Privacy Policy.

Who we are
Abra Travels is a booking platform. We list bus trips run by independent bus operators and help you book and pay for a seat. The journey itself is provided by the operator named on your ticket, who is responsible for the bus, the driver and the trip.

Your account
You sign in with your mobile number (a code is sent to you) or with your Google or Apple account. Give correct details and keep your account to yourself. You are responsible for what happens under your account. You must be at least 18 years old to book, or book through a parent or guardian.

Searching and prices
Prices are shown in Indian rupees. The price you see for a seat includes the operator's fare and our service charge. Before you pay, the booking summary shows the full amount: the fare, GST, the convenience fee and any offer you applied. You pay only the amount shown on that summary.

Holding a seat
When you choose seats we hold them for 10 minutes while you add passenger details and pay. If you do not finish in that time the seats are released and may be booked by someone else. A seat is yours only after the payment is confirmed.

Payment
Payments are taken by Razorpay. You can pay with UPI, card or net banking. We never see or store your card number. If money is taken from you but the booking is not confirmed, the amount is returned to the same payment method; this can take a few working days. A booking is confirmed only when you receive your ticket in the app and by message.

Your ticket and travelling
Your ticket shows a booking number (PNR) and a QR code. Carry it with a valid photo ID that matches the passenger name. Reach the boarding point at least 15 minutes before departure. The bus can leave on time without you if you are late. Seats marked for ladies can be booked only for women. Do not carry anything that is illegal or dangerous.

Offers and coupons
An offer works only on the trips and dates it names, for the number of uses it allows. It has no cash value, cannot be combined with another offer unless it says so, and can be withdrawn if it is misused.

Cancelling and refunds
You can cancel a booking in the app. The refund depends on how long before departure you cancel, as shown in the cancellation policy on the booking page and on your ticket. If the operator cancels the trip, you get a full refund. Refunds go back to the original payment method.

Changes by the operator
Operators may change a bus, a timing or a boarding point because of traffic, weather, breakdowns or road rules. We tell you about changes we know of through the app and by message. If a change does not suit you, you can cancel for a refund as set out above.

Safety
The app has safety tools, such as trip sharing and an SOS button. They help, but they do not replace calling the emergency services. Tell us at once if something goes wrong on a trip.

What we are not responsible for
We are not responsible for delays, accidents, loss or damage that happen on the journey or are caused by the operator, the driver or other people. Our responsibility for any booking is limited to the amount you paid for it. Nothing here removes rights you have under the law, including the Consumer Protection Act, 2019.

Using the app properly
Do not misuse the app, try to get into other people's accounts, book seats you do not plan to use, resell tickets, or use automated tools to book. We may suspend or close an account that does this.

Messages from us
We send you messages about your bookings, such as tickets, changes, reminders and refunds, by WhatsApp, email, SMS and notifications in the app. You can choose which other messages you receive in Profile, Notification settings. Some safety and booking messages cannot be turned off.

Changes to these terms
We may update these terms from time to time. The date at the top of this page shows when it was last changed. If you keep using the app after a change, you accept the new terms.

Complaints and contact
If you have a question or a complaint, open Support in the app and raise a ticket. We will reply to you there.

Law
These terms are governed by the laws of India. Disputes are subject to the courts of the city where Abra Travels has its registered office.`;

const PRIVACY = `This policy explains what personal information Abra Travels collects, why, who sees it, and the choices you have. We handle your information as required by Indian law, including the Digital Personal Data Protection Act, 2023 and the Information Technology Act, 2000.

What we collect
Account details: your name, mobile number and email address, and your language. If you sign in with Google or Apple we receive your name and email from them.

Booking details: the trips you search for and book, passenger names, ages and genders, the seats you chose, boarding and dropping points, GST details if you give them, and the offers you used.

Payment information: Razorpay processes your payment. We receive the result of the payment, the amount, and a payment reference. We do not receive or store your card number, UPI PIN or bank password.

Location: if you use live tracking or SOS during a trip, we use your phone's location while the trip is on. We ask for your permission first, and you can turn it off in your phone settings.

Device and usage: the type of phone or browser, the app version, and a device token so that we can send you notifications. We also keep records of actions on your account, for security and to prevent misuse.

Support: the messages and files you send us when you raise a ticket.

Why we use it
To create your account and sign you in. To make and confirm your bookings and send tickets. To take payments and give refunds. To tell you about your trip, such as changes, delays, boarding and reminders. To keep you safe and to respond to SOS alerts. To answer your support requests. To prevent fraud and misuse. To improve the app. To meet legal duties.

Who sees it
The bus operator and its driver and crew see the booking details they need to run your trip: your name, your seat, your boarding point and, when needed to reach you about the trip, your phone number.

Service providers who work for us see only what they need: Razorpay for payments, our messaging providers for WhatsApp, SMS and email, Firebase for sign-in and notifications, and our hosting providers.

We share information with the authorities if the law requires it, or when it is needed to protect your safety or ours. We do not sell your personal information.

If you share a trip with someone, they can see the trip details and the live location of the bus for that trip.

How long we keep it
We keep your account information while your account is open. We keep booking and payment records for as long as the law requires for tax and accounting. We delete or anonymise other information when it is no longer needed.

Your choices and rights
You can see and change your name, email and language in Profile. You can choose which messages you receive in Profile, Notification settings. You can sign out of all your devices in Profile. You can ask us to delete your account in Profile, Delete account; we will delete it unless you have an upcoming booking, or the law requires us to keep some records. You can also ask us to correct your information, tell you what we hold about you, or withdraw your consent, by raising a ticket in Support. You have the right to complain to the Data Protection Board of India.

Keeping it safe
We protect your information with encryption in transit, access rules, and activity logs. No system is perfectly secure; if there is a breach that affects you, we will tell you as the law requires.

Children
The app is meant for people aged 18 and over. A parent or guardian may book on behalf of a child.

Changes to this policy
We may update this policy. The date at the top of this page shows when it was last changed. For important changes we will tell you in the app.

Contact
For any question about your information, open Support in the app and raise a ticket.`;

export const DEFAULT_CONTENT_PAGES: readonly DefaultContentPage[] = [
  { key: 'terms', title: 'Terms & Conditions', body: TERMS },
  { key: 'privacy', title: 'Privacy Policy', body: PRIVACY },
];
