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
  RouteFaqView,
  RouteStopView,
} from '../../types';
import type { AbraPublicApi } from '../../abra-public-api-client';

export interface PostResult<T> {
  ok: boolean;
  data: T | null;
  message: string;
}

const slugOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Date in India time, YYYY-MM-DD, `days` from today. */
function indiaDate(days = 0): string {
  const now = new Date(Date.now() + days * 86_400_000 + 330 * 60_000);
  return now.toISOString().slice(0, 10);
}

/**
 * Reads the public API. Every value shown on the website comes from it: when the API has nothing
 * (or cannot be reached) the methods return an empty list or null and the page says so plainly.
 * Nothing is invented here.
 */
export class ApiClient implements AbraPublicApi {
  private get baseUrl(): string {
    return (
      (typeof window !== 'undefined'
        ? process.env.NEXT_PUBLIC_API_BASE_URL
        : process.env.API_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL) || 'http://localhost:4000'
    ).replace(/\/+$/, '');
  }

  private url(path: string): string {
    return `${this.baseUrl}/api/v1${path.startsWith('/') ? path : `/${path}`}`;
  }

  private async fetchApi<T>(path: string, revalidateSeconds = 300): Promise<T | null> {
    try {
      const res = await fetch(this.url(path), {
        headers: { Accept: 'application/json' },
        // In the browser a refresh must reach the server, not the browser's own cache
        ...(typeof window === 'undefined' ? { next: { revalidate: revalidateSeconds } } : { cache: 'no-store' as const }),
      });
      if (!res.ok) return null;
      const json = await res.json();
      return (json && typeof json === 'object' && 'data' in json ? json.data : json) as T;
    } catch {
      return null;
    }
  }

  private async postApi<T>(path: string, body: unknown): Promise<PostResult<T>> {
    try {
      const res = await fetch(this.url(path), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as
        | { data?: T; error?: { message?: string; details?: { issues?: Array<{ message?: string }> } } }
        | null;
      if (!res.ok) {
        const issue = json?.error?.details?.issues?.[0]?.message;
        return { ok: false, data: null, message: issue || json?.error?.message || 'Something went wrong. Please try again.' };
      }
      return { ok: true, data: (json?.data ?? null) as T | null, message: '' };
    } catch {
      return { ok: false, data: null, message: 'We could not reach Abra Travels. Check your connection and try again.' };
    }
  }

  async cities(): Promise<CityView[]> {
    const data = await this.fetchApi<CityView[]>('/cities?limit=50');
    return Array.isArray(data) ? data : [];
  }

  /** The city whose name or slug matches exactly (case does not matter). */
  private async cityByName(name: string): Promise<CityView | null> {
    const text = name.trim();
    if (!text) return null;
    const found = await this.fetchApi<CityView[]>(`/cities?query=${encodeURIComponent(text.slice(0, 40))}&limit=20`);
    const list = Array.isArray(found) ? found : [];
    const want = slugOf(text);
    return list.find((c) => slugOf(c.name) === want || c.slug === want) ?? null;
  }

  async popularRoutes(): Promise<PopularRouteView[]> {
    const data = await this.fetchApi<PopularRouteView[]>('/popular-routes', 60);
    return Array.isArray(data) ? data : [];
  }

  async searchTrips(from: string, to: string, date: string): Promise<TripSummaryView[]> {
    const [origin, destination] = await Promise.all([this.cityByName(from), this.cityByName(to)]);
    if (!origin || !destination || origin.id === destination.id) return [];
    const data = await this.fetchApi<TripSummaryView[]>(
      `/trips/search?from=${origin.id}&to=${destination.id}&date=${encodeURIComponent(date)}&pageSize=50`,
      60,
    );
    return Array.isArray(data) ? data : [];
  }

  async routePage(fromSlug: string, toSlug: string): Promise<RoutePageView | null> {
    const slug = `${fromSlug}-to-${toSlug}`;
    const route = await this.fetchApi<PopularRouteView>(`/popular-routes/${encodeURIComponent(slug)}`, 60);
    if (!route) return null;

    // The next day (of the coming three) that has buses, for the timetable and the stops
    let upcomingTrips: TripSummaryView[] = [];
    for (let day = 0; day < 3 && upcomingTrips.length === 0; day += 1) {
      upcomingTrips = await this.searchTrips(route.origin, route.destination, indiaDate(day));
    }
    const operators = [...new Set(upcomingTrips.map((t) => t.operator.name))];
    const points = (list: { id: string; name: string }[], type: RouteStopView['type']) => {
      const seen = new Map<string, RouteStopView>();
      for (const p of list) if (!seen.has(p.name)) seen.set(p.name, { id: p.id, name: p.name, type });
      return [...seen.values()];
    };
    const faqs: RouteFaqView[] = [];
    if (route.durationHours !== null) {
      faqs.push({
        question: `How long does the bus from ${route.origin} to ${route.destination} take?`,
        answer: `About ${route.durationHours} hours on the fastest scheduled route.`,
      });
    }
    faqs.push({
      question: `How many buses run from ${route.origin} to ${route.destination} this week?`,
      answer:
        route.busesThisWeek > 0
          ? `${route.busesThisWeek} buses are open for booking in the next 7 days.`
          : 'No buses are open for booking in the next 7 days yet.',
    });
    if (route.minFarePaise !== null) {
      faqs.push({
        question: 'What is the lowest fare?',
        answer: `Seats start from Rs ${Math.round(route.minFarePaise / 100)} this week (taxes and fees are shown before you pay).`,
      });
    }
    const first = upcomingTrips[0];
    if (first) {
      const time = new Date(first.departureAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
      faqs.push({
        question: `When is the earliest bus on ${first.travelDate}?`,
        answer: `${first.operator.name} leaves at ${time}.`,
      });
    }

    return {
      name: route.name,
      slug: route.slug,
      origin: route.origin,
      destination: route.destination,
      distanceKm: route.distanceKm,
      durationHours: route.durationHours,
      operatorCount: operators.length,
      lowestFarePaise: route.minFarePaise,
      busesThisWeek: route.busesThisWeek,
      operators,
      upcomingTrips,
      boardingPoints: points(upcomingTrips.flatMap((t) => t.boardingPoints), 'BOARDING'),
      droppingPoints: points(upcomingTrips.flatMap((t) => t.droppingPoints), 'DROPPING'),
      faqs,
    };
  }

  async cityPage(citySlug: string): Promise<CityPageView | null> {
    const city = await this.cityByName(citySlug.replace(/-/g, ' '));
    if (!city) return null;
    const allRoutes = await this.popularRoutes();
    return {
      city,
      popularRoutesFromCity: allRoutes.filter((r) => slugOf(r.origin) === slugOf(city.name)),
      boardingPoints: [],
    };
  }

  async operators(): Promise<Array<{ name: string; slug: string }>> {
    const data = await this.fetchApi<Array<{ name: string; slug: string }>>('/content/operators', 300);
    return Array.isArray(data) ? data : [];
  }

  async operatorPage(slug: string): Promise<OperatorPageView | null> {
    return this.fetchApi<OperatorPageView>(`/content/operators/${encodeURIComponent(slug)}`, 60);
  }

  async offers(): Promise<PublicOfferView[]> {
    const data = await this.fetchApi<PublicOfferView[]>('/offers', 60);
    return Array.isArray(data) ? data : [];
  }

  async banners(): Promise<PublicBannerView[]> {
    const data = await this.fetchApi<PublicBannerView[]>('/banners', 60);
    return Array.isArray(data) ? data : [];
  }

  async faqs(): Promise<FaqView[]> {
    const data = await this.fetchApi<FaqView[]>('/content/faqs', 60);
    return Array.isArray(data) ? data : [];
  }

  async contentPage(key: string): Promise<PublicPageView | null> {
    return this.fetchApi<PublicPageView>(`/content/pages/${encodeURIComponent(key)}`, 60);
  }

  async contact(): Promise<ContactView> {
    const data = await this.fetchApi<ContactView>('/content/contact', 60);
    return (
      data ?? { configured: false, phone: '', whatsapp: '', email: '', address: '', hours: '', emergency: '', updatedAt: null }
    );
  }

  async trackBooking(pnr: string, phone: string): Promise<TrackingBookingView> {
    const res = await this.postApi<TrackingBookingView>('/public/track', { pnr, phone });
    if (res.ok && res.data) return res.data;
    return { found: false, message: res.message || 'We could not find a trip for this PNR and phone number.' };
  }

  async sharedJourney(token: string): Promise<SharedJourneyView | null> {
    return this.fetchApi<SharedJourneyView>(`/public/share/${encodeURIComponent(token)}`, 10);
  }

  async guides(): Promise<GuideView[]> {
    const data = await this.fetchApi<GuideView[]>('/content/guides', 60);
    return Array.isArray(data) ? data : [];
  }

  async guide(slug: string): Promise<GuideView | null> {
    return this.fetchApi<GuideView>(`/content/guides/${encodeURIComponent(slug)}`, 60);
  }

  async sendContactMessage(data: ContactMessageInput): Promise<{ success: boolean; message: string }> {
    const res = await this.postApi<{ success: boolean; message: string }>('/public/enquiries', { type: 'contact', ...data });
    return res.ok && res.data ? res.data : { success: false, message: res.message };
  }

  async sendPartnerEnquiry(data: PartnerEnquiryInput): Promise<{ success: boolean; message: string }> {
    const { ownerName, ...rest } = data;
    const res = await this.postApi<{ success: boolean; message: string }>('/public/enquiries', {
      type: 'partner',
      name: ownerName,
      ...rest,
    });
    return res.ok && res.data ? res.data : { success: false, message: res.message };
  }
}
