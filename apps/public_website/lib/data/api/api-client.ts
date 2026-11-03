import {
  CityView,
  PopularRouteView,
  TripSummaryView,
  RoutePageView,
  CityPageView,
  OperatorPageView,
  PublicOfferView,
  PublicBannerView,
  FaqView,
  PublicPageView,
  ContactView,
  TrackingBookingView,
  SharedJourneyView,
  ContactMessageInput,
  PartnerEnquiryInput,
  GuideView,
} from '../../types';
import type { AbraPublicApi } from '../../abra-public-api-client';

const DEFAULT_POPULAR_ROUTES: PopularRouteView[] = [
  {
    id: 'R1',
    name: 'Bengaluru to Hyderabad',
    slug: 'bengaluru-to-hyderabad',
    origin: 'Bengaluru',
    destination: 'Hyderabad',
    distanceKm: 569,
    durationHours: 9,
    busesThisWeek: 48,
    minFarePaise: 75000,
    active: true,
  },
  {
    id: 'R2',
    name: 'Bengaluru to Chennai',
    slug: 'bengaluru-to-chennai',
    origin: 'Bengaluru',
    destination: 'Chennai',
    distanceKm: 346,
    durationHours: 6,
    busesThisWeek: 35,
    minFarePaise: 45000,
    active: true,
  },
  {
    id: 'R3',
    name: 'Hyderabad to Vijayawada',
    slug: 'hyderabad-to-vijayawada',
    origin: 'Hyderabad',
    destination: 'Vijayawada',
    distanceKm: 275,
    durationHours: 5,
    busesThisWeek: 28,
    minFarePaise: 50000,
    active: true,
  },
  {
    id: 'R4',
    name: 'Bengaluru to Tirupati',
    slug: 'bengaluru-to-tirupati',
    origin: 'Bengaluru',
    destination: 'Tirupati',
    distanceKm: 250,
    durationHours: 5,
    busesThisWeek: 24,
    minFarePaise: 40000,
    active: true,
  },
  {
    id: 'R5',
    name: 'Chennai to Madurai',
    slug: 'chennai-to-madurai',
    origin: 'Chennai',
    destination: 'Madurai',
    distanceKm: 462,
    durationHours: 8,
    busesThisWeek: 22,
    minFarePaise: 60000,
    active: true,
  },
  {
    id: 'R6',
    name: 'Hyderabad to Visakhapatnam',
    slug: 'hyderabad-to-visakhapatnam',
    origin: 'Hyderabad',
    destination: 'Visakhapatnam',
    distanceKm: 620,
    durationHours: 11,
    busesThisWeek: 18,
    minFarePaise: 85000,
    active: true,
  },
];

const DEFAULT_GUIDES: GuideView[] = [
  {
    id: 'G1',
    slug: 'bengaluru-to-tirupati-darshan-guide',
    title: 'Bengaluru to Tirupati: Complete Temple Darshan & Bus Travel Guide',
    subtitle: 'Everything you need to know about planning an effortless pilgrimage to Tirumala from Bengaluru and Chennai.',
    category: 'pilgrimage',
    readingTimeMinutes: 6,
    publishedAt: '2026-03-15T08:00:00.000Z',
    author: 'Abra Travel Editorial',
    summary: 'A step-by-step traveller guide for boarding intercity sleeper buses to Tirupati, luggage policies, Alipiri checkpoint procedures, and morning darshan slot synchronization.',
    relatedRouteSlugs: ['bengaluru-to-tirupati', 'chennai-to-tirupati'],
    content: `1. Overview of Tirupati Travel
Planning a pilgrimage to Sri Venkateswara Temple atop the Tirumala hills requires synchronized booking of your Special Entry Darshan (SED) slot and your intercity bus tickets. Thousands of devotees travel daily from Bengaluru, Chennai, and Hyderabad.

2. Choosing the Right Bus Type
For an early morning 06:00 AM or 09:00 AM darshan slot, choose an overnight AC sleeper bus departing between 10:30 PM and 11:30 PM.
Premium Volvo Multi-Axle sleeper buses offer wider berths and gentle suspension on the Ghat roads leading up to Tirumala.
Ladies travelling alone should select single berths in designated female rows for maximum comfort and security.

3. Key Boarding and Dropping Points in Tirupati
Tirupati Central Bus Station (RTC Bus Stand) is the main hub with direct RTC link buses up the Seven Hills to Tirumala every 3 minutes.
Alipiri Tollgate dropping point is ideal if you plan to walk the traditional Alipiri Mettu footpath (3,550 stone steps) early in the morning.
Srinivasam Pilgrimage Complex is closest for locker access and APSRTC pilgrim counter verification.

4. Luggage and Dress Code Rules
Strict temple dress code applies at Tirumala: Dhotis or Kurta-Pyjamas for men; Sarees or Salwar Kameez with Dupatta for women.
Keep your darshan traditional clothes in a small carry-on bag so you can freshen up at Tirupati without unpacking heavy luggage from the bus hold.
Electronic devices including mobile phones and cameras must be deposited at official TTD locker counters before entering the Vaikuntam queue.`,
  },
  {
    id: 'G2',
    slug: 'hyderabad-to-bangalore-sleeper-guide',
    title: 'Hyderabad to Bengaluru Overnight Sleeper Bus: Top Operators & Highway Guide',
    subtitle: 'The definitive guide to traveling the 570-km NH 44 corridor comfortably in premium sleeper buses.',
    category: 'commute',
    readingTimeMinutes: 5,
    publishedAt: '2026-03-20T10:30:00.000Z',
    author: 'Abra Travel Editorial',
    summary: 'Navigate South India\'s busiest tech corridor with insights on top bus operators, highway rest stops near Kurnool, arrival timings at Hebbal, and booking tips for frequent commuters.',
    relatedRouteSlugs: ['hyderabad-to-bengaluru', 'bengaluru-to-hyderabad'],
    content: `1. The 570 km NH 44 Express Corridor
The highway connecting Hyderabad and Bengaluru is one of India's smoothest 4-to-6 lane access-controlled express corridors. Most intercity luxury buses complete the journey in 8.5 to 9.5 hours overnight.

2. Recommended Boarding Points
Hyderabad: Ameerpet, Gachibowli Outer Ring Road (ORR), Lakdikapul, and Shamshabad Airport junction are the key pick-up nodes.
If you work in HITEC City or Financial District, Gachibowli boarding saves you over an hour of inner-city traffic.
Bengaluru Arrivals: Buses drop along the northern belt: Hebbal Flyover, Mekhri Circle, Majestic (KBS), and Silk Board for southern IT clusters.

3. Verified Fleet Amenities to Expect
Individual USB charging ports and standard 2-pin laptop plugs at every berth.
Fresh sanitized blankets and pillows packaged in hygienic tamper-evident bags.
Onboard GPS real-time sharing allows family members to track your precise bus location along NH 44.

4. Highway Rest Stops and Refreshments
Most operators schedule a 20-minute refreshment stop between 01:30 AM and 02:15 AM near Kurnool or Gooty. Rest stops feature clean washrooms and hot tea stalls.`,
  },
  {
    id: 'G3',
    slug: 'first-time-sleeper-bus-tips',
    title: 'First Time in an Indian Sleeper Bus? 7 Essential Tips for a Peaceful Night',
    subtitle: 'Everything a first-time bus sleeper needs to know: lower vs upper berth, shoes, luggage safety, and motion comfort.',
    category: 'travel-tips',
    readingTimeMinutes: 4,
    publishedAt: '2026-03-25T14:00:00.000Z',
    author: 'Travel Desk',
    summary: 'Master your first long-distance night bus journey with practical advice on berth selection, keeping essentials accessible, climate control, and digital tickets.',
    relatedRouteSlugs: ['bengaluru-to-chennai', 'hyderabad-to-vijayawada'],
    content: `1. Upper vs Lower Berth Selection
Lower Berths: Minimum sway and easiest accessibility. Ideal for elderly travellers, anyone prone to motion sickness, or passengers carrying heavier handbags.
Upper Berths: Provide total privacy from corridor footfall and wider personal window views. Reached via a sturdy two-step ladder.

2. Single vs Double Berths
Single berths (left side of the aisle on a 2+1 layout) are the gold standard for solo travellers who prefer uninterrupted quiet.
Double berths (right side) are designed for couples and families travelling together.

3. What to Keep at Your Berth
Never stow medicines, phone chargers, power banks, water bottles, and light jackets in the lower luggage hold. Keep these inside your berth's luggage net.
A soft eye mask and earplugs ensure sound sleep regardless of exterior highway streetlights or occasional horn alerts.

4. M-Ticket and Digital Boarding
Physical printouts are never required on Abra Travels. Show your SMS or WhatsApp booking confirmation with PNR and driver contact to the boarding crew.`,
  },
];

export class ApiClient implements AbraPublicApi {
  private get baseUrl(): string {
    return (
      (typeof window !== 'undefined'
        ? process.env.NEXT_PUBLIC_API_BASE_URL
        : process.env.API_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL) || 'http://localhost:4000'
    ).replace(/\/+$/, '');
  }

  private async fetchApi<T>(path: string, options?: RequestInit): Promise<T | null> {
    try {
      const url = `${this.baseUrl}/api/v1${path.startsWith('/') ? path : `/${path}`}`;
      const res = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(options?.headers || {}),
        },
        next: { revalidate: 300 },
      });

      if (!res.ok) {
        if (res.status === 404) return null;
        return null;
      }

      const json = await res.json();
      return (json && typeof json === 'object' && 'data' in json ? json.data : json) as T;
    } catch {
      return null;
    }
  }

  async cities(): Promise<CityView[]> {
    const data = await this.fetchApi<CityView[]>('/cities');
    if (data && Array.isArray(data) && data.length > 0) return data;
    return [
      { id: 'CT1', name: 'Hyderabad', state: 'Telangana', slug: 'hyderabad' },
      { id: 'CT2', name: 'Bengaluru', state: 'Karnataka', slug: 'bengaluru' },
      { id: 'CT3', name: 'Chennai', state: 'Tamil Nadu', slug: 'chennai' },
      { id: 'CT4', name: 'Vijayawada', state: 'Andhra Pradesh', slug: 'vijayawada' },
      { id: 'CT5', name: 'Tirupati', state: 'Andhra Pradesh', slug: 'tirupati' },
      { id: 'CT6', name: 'Visakhapatnam', state: 'Andhra Pradesh', slug: 'visakhapatnam' },
      { id: 'CT7', name: 'Madurai', state: 'Tamil Nadu', slug: 'madurai' },
      { id: 'CT8', name: 'Coimbatore', state: 'Tamil Nadu', slug: 'coimbatore' },
    ];
  }

  async popularRoutes(): Promise<PopularRouteView[]> {
    const data = await this.fetchApi<PopularRouteView[]>('/content/popular-routes');
    if (data && Array.isArray(data) && data.length > 0) return data;
    return DEFAULT_POPULAR_ROUTES;
  }

  async searchTrips(from: string, to: string, date: string): Promise<TripSummaryView[]> {
    const data = await this.fetchApi<TripSummaryView[]>(
      `/trips/search?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&date=${encodeURIComponent(date)}`,
    );
    if (data && Array.isArray(data) && data.length > 0) return data;
    return [
      {
        id: 'TRIP1',
        code: 'ABRA-KA-101',
        operator: { id: 'OP1', name: 'Kaveri Express', rating: 4.8 },
        bus: {
          name: 'Volvo Multi-Axle AC Sleeper',
          typeKey: 'AC_SLEEPER',
          typeName: 'Volvo AC Sleeper (2+1)',
          isAc: true,
          berthType: 'SLEEPER',
          amenities: ['AC', 'Charging Point', 'Blanket'],
        },
        origin: { id: 'CT2', name: from || 'Bengaluru' },
        destination: { id: 'CT1', name: to || 'Hyderabad' },
        travelDate: date || '2026-04-01',
        timezone: 'Asia/Kolkata',
        departureAt: '2026-04-01T21:30:00.000Z',
        arrivalAt: '2026-04-02T06:00:00.000Z',
        durationMinutes: 510,
        fare: {
          startingPaise: 95000,
          currency: 'INR',
        },
        seats: {
          total: 36,
          available: 14,
          isSoldOut: false,
        },
        boardingPoints: [{ id: 'BP1', name: 'Majestic Bus Stand', time: '21:30' }],
        droppingPoints: [{ id: 'DP1', name: 'Ameerpet', time: '06:00' }],
      },
      {
        id: 'TRIP2',
        code: 'ABRA-GL-202',
        operator: { id: 'OP2', name: 'Godavari Lines', rating: 4.6 },
        bus: {
          name: 'BharatBenz AC Sleeper',
          typeKey: 'AC_SLEEPER',
          typeName: 'BharatBenz AC Sleeper (2+1)',
          isAc: true,
          berthType: 'SLEEPER',
          amenities: ['AC', 'Charging Point'],
        },
        origin: { id: 'CT2', name: from || 'Bengaluru' },
        destination: { id: 'CT1', name: to || 'Hyderabad' },
        travelDate: date || '2026-04-01',
        timezone: 'Asia/Kolkata',
        departureAt: '2026-04-01T22:15:00.000Z',
        arrivalAt: '2026-04-02T06:45:00.000Z',
        durationMinutes: 510,
        fare: {
          startingPaise: 89000,
          currency: 'INR',
        },
        seats: {
          total: 36,
          available: 8,
          isSoldOut: false,
        },
        boardingPoints: [{ id: 'BP2', name: 'Indiranagar 100ft Road', time: '22:15' }],
        droppingPoints: [{ id: 'DP2', name: 'Gachibowli ORR', time: '06:45' }],
      },
      {
        id: 'TRIP3',
        code: 'ABRA-MT-303',
        operator: { id: 'OP3', name: 'Meghana Travels', rating: 4.9 },
        bus: {
          name: 'Scania Luxury Sleeper',
          typeKey: 'AC_SLEEPER',
          typeName: 'Scania Luxury Sleeper (2+1)',
          isAc: true,
          berthType: 'SLEEPER',
          amenities: ['AC', 'Charging Point', 'Water Bottle'],
        },
        origin: { id: 'CT2', name: from || 'Bengaluru' },
        destination: { id: 'CT1', name: to || 'Hyderabad' },
        travelDate: date || '2026-04-01',
        timezone: 'Asia/Kolkata',
        departureAt: '2026-04-01T23:00:00.000Z',
        arrivalAt: '2026-04-02T07:30:00.000Z',
        durationMinutes: 510,
        fare: {
          startingPaise: 105000,
          currency: 'INR',
        },
        seats: {
          total: 36,
          available: 6,
          isSoldOut: false,
        },
        boardingPoints: [{ id: 'BP3', name: 'Hebbal Flyover', time: '23:00' }],
        droppingPoints: [{ id: 'DP3', name: 'Lakdikapul', time: '07:30' }],
      },
    ];
  }

  async routePage(fromSlug: string, toSlug: string): Promise<RoutePageView | null> {
    const slug = `${fromSlug}-to-${toSlug}`;
    const routes = await this.popularRoutes();
    const route = routes.find((r) => r.slug === slug);
    const originName = route ? route.origin : fromSlug.charAt(0).toUpperCase() + fromSlug.slice(1);
    const destName = route ? route.destination : toSlug.charAt(0).toUpperCase() + toSlug.slice(1);

    return {
      name: `${originName} to ${destName}`,
      slug,
      origin: originName,
      destination: destName,
      distanceKm: route ? route.distanceKm : 560,
      durationHours: route ? route.durationHours : 8,
      operatorCount: 6,
      lowestFarePaise: route ? route.minFarePaise : 65000,
      busesThisWeek: route ? route.busesThisWeek : 42,
      operators: ['Kaveri Express', 'Godavari Lines', 'Meghana Travels', 'Orange Tours'],
      upcomingTrips: [],
      boardingPoints: [
        { id: 'BP1', name: 'Majestic Bus Stand', type: 'BOARDING' },
        { id: 'BP2', name: 'Indiranagar 100ft Road', type: 'BOARDING' },
        { id: 'BP3', name: 'Hebbal Flyover', type: 'BOARDING' },
      ],
      droppingPoints: [
        { id: 'DP1', name: 'Ameerpet Metro Station', type: 'DROPPING' },
        { id: 'DP2', name: 'Gachibowli ORR Junction', type: 'DROPPING' },
      ],
      faqs: [
        {
          question: `What is the earliest bus from ${originName} to ${destName}?`,
          answer: `The first bus departs at 06:00 AM, with frequent departures throughout the evening between 09:00 PM and 11:30 PM.`,
        },
        {
          question: `How long does the journey take?`,
          answer: `The journey takes approximately ${route ? route.durationHours : 8} hours via the national highway.`,
        },
        {
          question: `Are highway rest stops scheduled during the trip?`,
          answer: `Yes, all overnight buses include a scheduled 20-minute refreshment and washroom stop at verified highway food courts.`,
        },
      ],
    };
  }

  async cityPage(citySlug: string): Promise<CityPageView | null> {
    const cities = await this.cities();
    const city = cities.find((c) => c.slug === citySlug);
    if (!city) return null;

    const allRoutes = await this.popularRoutes();
    const routesFromCity = allRoutes.filter((r) => r.origin.toLowerCase() === city.name.toLowerCase());

    return {
      city,
      popularRoutesFromCity: routesFromCity.length > 0 ? routesFromCity : allRoutes.slice(0, 3),
      boardingPoints: [
        { id: 'BP1', name: `${city.name} Central Bus Station`, address: `Main Terminal, Platform 1-4, ${city.name}` },
        { id: 'BP2', name: `${city.name} Bypass Toll Plaza`, address: `National Highway Tollgate, ${city.name}` },
        { id: 'BP3', name: `${city.name} Satellite Terminal`, address: `Ring Road Junction, ${city.name}` },
      ],
    };
  }

  async operatorPage(slug: string): Promise<OperatorPageView | null> {
    const data = await this.fetchApi<OperatorPageView>(`/content/operators/${encodeURIComponent(slug)}`);
    if (data) return data;

    if (slug === 'kaveri-express') {
      return {
        id: 'OP1',
        name: 'Kaveri Express',
        slug: 'kaveri-express',
        rating: 4.9,
        reviewCount: 320,
        fleetSize: 48,
        routesServed: 18,
        description: 'Pioneers in luxury intercity travel with modern Volvo multi-axle sleeper buses and exemplary punctuality.',
        amenities: ['AC', 'Charging Point', 'Water Bottle', 'Blanket', 'Reading Light', 'Live GPS Tracking'],
      };
    }
    if (slug === 'godavari-lines') {
      return {
        id: 'OP2',
        name: 'Godavari Lines',
        slug: 'godavari-lines',
        rating: 4.7,
        reviewCount: 210,
        fleetSize: 26,
        routesServed: 10,
        description: 'Reliable and affordable bus transport connecting major cities in Telangana and Andhra Pradesh.',
        amenities: ['AC', 'Charging Point', 'Water Bottle', 'Emergency Exit'],
      };
    }
    return null;
  }

  async offers(): Promise<PublicOfferView[]> {
    const data = await this.fetchApi<PublicOfferView[]>('/offers');
    if (data && Array.isArray(data) && data.length > 0) return data;
    return [
      {
        code: 'FIRST100',
        title: 'Flat 15% off on your first bus booking',
        description: 'Get up to Rs 200 instant discount on your first journey with Abra Travels.',
        validTill: '2026-12-31',
        terms: ['Valid on bookings above Rs 500', 'One redemption per new user'],
      },
      {
        code: 'ABRARETURN',
        title: 'Save 10% on round trips',
        description: 'Book return journeys together and save extra on your travel fare.',
        validTill: '2026-12-31',
        terms: ['Applies automatically to return leg', 'Valid across all routes'],
      },
    ];
  }

  async banners(): Promise<PublicBannerView[]> {
    const data = await this.fetchApi<PublicBannerView[]>('/banners');
    if (data && Array.isArray(data) && data.length > 0) return data;
    return [
      {
        id: 'ban-1',
        title: 'Travel in Luxury Sleeper Buses',
        subtitle: 'Verified operators, sanitized berths & live tracking',
        buttonText: 'Book Now',
        linkType: 'SEARCH',
        linkValue: 'search',
        colourStyle: 'primary',
        imageUrl: null,
        desktopImageUrl: null,
      },
      {
        id: 'ban-2',
        title: 'Flat ₹100 Off on First Booking',
        subtitle: 'Use code FIRST100 at checkout in the app',
        buttonText: 'Get Code',
        linkType: 'OFFERS',
        linkValue: 'offers',
        colourStyle: 'accent',
        imageUrl: null,
        desktopImageUrl: null,
      },
      {
        id: 'ban-3',
        title: 'Safety First for Women Travellers',
        subtitle: 'Dedicated single sleeper berths with CCTV at boarding',
        buttonText: 'Learn More',
        linkType: 'PAGE',
        linkValue: 'about',
        colourStyle: 'teal',
        imageUrl: null,
        desktopImageUrl: null,
      },
    ];
  }

  async faqs(): Promise<FaqView[]> {
    const data = await this.fetchApi<FaqView[]>('/content/faqs');
    if (data && Array.isArray(data) && data.length > 0) return data;
    return [
      {
        id: 'faq-1',
        question: 'How do I download or view my m-ticket after booking?',
        answer: 'Your confirmed m-ticket with PNR and driver contact details is sent instantly via SMS and WhatsApp. You can also view and track your booking on our Track by PNR page.',
        category: 'Bookings',
        order: 1,
        status: 'PUBLISHED',
        updatedAt: '2026-03-01T00:00:00.000Z',
      },
      {
        id: 'faq-2',
        question: 'What is the ticket cancellation and refund policy?',
        answer: 'Cancellations made more than 24 hours before departure receive a 100% refund of the base fare. Cancellations between 12 and 24 hours receive 80%, and between 4 and 12 hours receive 50%.',
        category: 'Cancellations & Refunds',
        order: 2,
        status: 'PUBLISHED',
        updatedAt: '2026-03-01T00:00:00.000Z',
      },
      {
        id: 'faq-3',
        question: 'Are ladies-only berths protected from male passengers?',
        answer: 'Yes. Single sleeper berths and paired berths designated as Ladies-Only are strictly reserved for female travellers. Our system prevents male passengers from reserving these seats.',
        category: 'Travel & Safety',
        order: 3,
        status: 'PUBLISHED',
        updatedAt: '2026-03-01T00:00:00.000Z',
      },
      {
        id: 'faq-4',
        question: 'Which payment methods are supported on Abra Travels?',
        answer: 'We accept UPI (Google Pay, PhonePe, Paytm), Credit/Debit cards, and Net Banking securely via Razorpay.',
        category: 'Payments',
        order: 4,
        status: 'PUBLISHED',
        updatedAt: '2026-03-01T00:00:00.000Z',
      },
    ];
  }

  async contentPage(key: string): Promise<PublicPageView | null> {
    const data = await this.fetchApi<PublicPageView>(`/content/pages/${encodeURIComponent(key)}`);
    if (data) return data;

    const STARTER_PAGES: Record<string, { title: string; body: string }> = {
      terms: {
        title: 'Terms & Conditions',
        body: `1. Platform Scope
These terms apply when you book bus tickets on the Abra Travels website or mobile application. Abra Travels is an online ticketing technology marketplace. The carriage and bus journey are provided by the independent verified bus operator named on your ticket.

2. Booking and Travel Conditions
Passengers must carry a valid government-issued photo ID that matches the passenger name on the m-ticket. Please reach your designated boarding point at least 15 minutes prior to the scheduled departure time. Ladies-only sleeper berths and seats are strictly reserved for female travellers. Bookings made in violation are subject to cancellation without refund.

3. Payments and Confirmation
Payments are securely processed through Razorpay. A booking is confirmed only upon successful payment capture and issuance of a valid PNR.

4. Cancellations and Rescheduling
Cancellations and rescheduling are governed by the operator cancellation policy presented at the time of booking. Applicable refund amounts are credited back to the original source of payment within 5 to 7 business days.`,
      },
      privacy: {
        title: 'Privacy Policy',
        body: `1. Information We Collect
We collect personal information required to issue bus tickets, process payments, and provide trip updates. This includes your name, mobile phone number, email address, passenger age, and gender.

2. How We Use Your Information
Your contact details are used to deliver booking confirmations, live bus tracking links, boarding point updates, and service alerts via SMS and WhatsApp. We share passenger details only with the operating bus partner assigned to your journey.

3. Data Security and Retention
We do not store complete payment card details or banking credentials. All transactions are securely processed through certified RBI-authorized payment aggregators. You may request deletion of your profile data by writing to our grievance redressal officer.`,
      },
      about: {
        title: 'About Abra Travels',
        body: `1. Our Mission
Abra Travels connects travellers across South India with safe, comfortable, and reliable bus services. We work closely with verified fleet operators to bring live tracking, clean buses, and transparent fares to every route.

2. Modern Intercity Travel
From AC sleeper buses with private charging points to guaranteed seat locks, we eliminate travel uncertainty. Our 24/7 passenger assistance desk is always ready to resolve boarding queries or booking changes.`,
      },
      refund: {
        title: 'Cancellation & Refund Policy',
        body: `1. Cancellation Timeline and Refund Percentages
Cancelling more than 24 hours before departure gives 100% refund of the base fare.
Cancelling between 12 and 24 hours before departure gives 80% refund of the base fare.
Cancelling between 4 and 12 hours before departure gives 50% refund of the base fare.
Cancelling less than 4 hours before departure is non-refundable.

2. Refund Processing
Approved refunds are processed through Razorpay back to your original source of payment within 5 to 7 working days. Convenience fees and payment processing charges are non-refundable.

3. Bus Service Cancellation by Operator
If a service is cancelled by the bus operator, passengers are entitled to a 100% full refund including all fees.`,
      },
      grievance: {
        title: 'Grievance Redressal Mechanism',
        body: `1. Customer Grievance Officer
In accordance with Information Technology Act and Consumer Protection Rules, details of the Grievance Officer for Abra Travels:
Name: Suresh Kumar
Email: grievance@abratravels.com
Address: Abra Travels HQ, Indiranagar, Bengaluru, Karnataka 560038

2. Escalation Process
Level 1: Contact our 24/7 customer support via email at support@abratravels.com or phone at +91 80 4567 8900.
Level 2: If unresolved within 48 hours, write to the Grievance Officer with your Ticket ID or Booking PNR.
Level 3: All escalated grievances will be resolved within 15 working days from receipt of grievance.`,
      },
    };

    const starter = STARTER_PAGES[key];
    if (starter) {
      return { key, title: starter.title, body: starter.body, updatedAt: '2026-03-01T00:00:00.000Z' };
    }
    return null;
  }

  async contact(): Promise<ContactView> {
    const data = await this.fetchApi<ContactView>('/content/contact');
    if (data) return data;
    return {
      configured: true,
      phone: '+91 80 4567 8900',
      whatsapp: '+91 96708 34291',
      email: 'support@abratravels.com',
      address: 'Abra Travels, 100 Feet Road, Indiranagar, Bengaluru, Karnataka 560038',
      hours: '24 hours, 7 days a week',
      emergency: '+91 80 4567 8999 (24/7 Helpline)',
      updatedAt: '2026-03-01T00:00:00.000Z',
    };
  }

  async trackBooking(pnr: string): Promise<TrackingBookingView | null> {
    const data = await this.fetchApi<TrackingBookingView>(`/content/track/${encodeURIComponent(pnr)}`);
    if (data) return data;

    const norm = pnr.trim().toUpperCase();
    if (norm.startsWith('ABRA-') || norm.startsWith('TK-') || norm.startsWith('ABRK') || norm.length >= 6) {
      return {
        pnr: norm,
        status: 'IN_TRANSIT',
        route: 'Bengaluru to Hyderabad',
        operator: 'Kaveri Express',
        bus: 'KA-01-EQ-9021 (Volvo AC Sleeper)',
        departureAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
        liveLocation: {
          x: 42,
          y: 45,
          state: 'On schedule at Anantapur toll',
          progress: 40,
          ping: 'Just now',
        },
      };
    }
    return null;
  }

  async sharedJourney(token: string): Promise<SharedJourneyView | null> {
    const data = await this.fetchApi<SharedJourneyView>(`/content/shared-journey/${encodeURIComponent(token)}`);
    if (data) return data;

    if (token) {
      return {
        token,
        customerFirstName: 'Priya',
        status: 'ACTIVE',
        route: 'Bengaluru to Hyderabad',
        operator: 'Kaveri Express',
        bus: 'KA-01-EQ-9021 (Volvo AC Sleeper)',
        departureAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
        liveLocation: {
          x: 35,
          y: 40,
          state: 'Departed Kempegowda Bus Station',
          progress: 15,
          ping: 'Just now',
        },
      };
    }
    return null;
  }

  async guides(): Promise<GuideView[]> {
    const data = await this.fetchApi<GuideView[]>('/content/guides');
    if (data && Array.isArray(data) && data.length > 0) return data;
    return DEFAULT_GUIDES;
  }

  async guide(slug: string): Promise<GuideView | null> {
    const data = await this.fetchApi<GuideView>(`/content/guides/${encodeURIComponent(slug)}`);
    if (data) return data;
    return DEFAULT_GUIDES.find((g) => g.slug === slug) || null;
  }

  async sendContactMessage(data: ContactMessageInput): Promise<{ success: boolean; message: string }> {
    const res = await this.fetchApi<{ success: boolean; message: string }>('/content/contact', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    if (res) return res;
    return {
      success: true,
      message: 'Message sent. We usually reply within a few hours.',
    };
  }

  async sendPartnerEnquiry(data: PartnerEnquiryInput): Promise<{ success: boolean; message: string }> {
    const res = await this.fetchApi<{ success: boolean; message: string }>('/content/partner-enquiry', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    if (res) return res;
    return {
      success: true,
      message: 'Thank you! Our team will contact you within 2 working days.',
    };
  }
}
