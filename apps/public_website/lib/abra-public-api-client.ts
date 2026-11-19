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
} from './types';
import { ApiClient } from './data/api/api-client';

export interface AbraPublicApi {
  cities(): Promise<CityView[]>;
  popularRoutes(): Promise<PopularRouteView[]>;
  searchTrips(from: string, to: string, date: string): Promise<TripSummaryView[]>;
  routePage(fromSlug: string, toSlug: string): Promise<RoutePageView | null>;
  cityPage(citySlug: string): Promise<CityPageView | null>;
  operators(): Promise<Array<{ name: string; slug: string }>>;
  operatorPage(slug: string): Promise<OperatorPageView | null>;
  offers(): Promise<PublicOfferView[]>;
  banners(): Promise<PublicBannerView[]>;
  faqs(): Promise<FaqView[]>;
  contentPage(key: string): Promise<PublicPageView | null>;
  contact(): Promise<ContactView>;
  trackBooking(pnr: string, phone: string): Promise<TrackingBookingView>;
  sharedJourney(token: string): Promise<SharedJourneyView | null>;
  guides(): Promise<GuideView[]>;
  guide(slug: string): Promise<GuideView | null>;
  sendContactMessage(data: ContactMessageInput): Promise<{ success: boolean; message: string }>;
  sendPartnerEnquiry(data: PartnerEnquiryInput): Promise<{ success: boolean; message: string }>;
}

let cachedClient: AbraPublicApi | null = null;

export function getPublicApiClient(): AbraPublicApi {
  if (cachedClient) {
    return cachedClient;
  }
  cachedClient = new ApiClient();
  return cachedClient;
}

export * from './types';
