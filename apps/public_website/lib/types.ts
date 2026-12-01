export interface CityView {
  id: string;
  name: string;
  state: string;
  slug: string;
}

export interface PlaceView {
  id: string;
  name: string;
}

export interface TripPointSummaryView {
  id: string;
  name: string;
  time: string;
}

export interface TripSummaryView {
  id: string;
  code: string;
  operator: PlaceView & { rating?: number };
  bus: {
    name: string;
    typeKey: string;
    typeName: string;
    isAc: boolean;
    berthType: string;
    amenities: string[];
  };
  origin: PlaceView;
  destination: PlaceView;
  travelDate: string;
  timezone: string;
  departureAt: string;
  arrivalAt: string;
  durationMinutes: number;
  fare: {
    startingPaise: number;
    currency: string;
  };
  seats: {
    total: number;
    available: number;
    isSoldOut: boolean;
  };
  boardingPoints: TripPointSummaryView[];
  droppingPoints: TripPointSummaryView[];
}

export interface PopularRouteView {
  slug: string;
  name: string;
  origin: string;
  destination: string;
  /** Null when no route of this pair has a distance on file. */
  distanceKm: number | null;
  durationHours: number | null;
  /** Bookable trips in the next 7 days. */
  busesThisWeek: number;
  /** Lowest seat price a customer pays (commission included); null when no trip this week. */
  minFarePaise: number | null;
}

export interface RouteStopView {
  id: string;
  name: string;
  type: 'BOARDING' | 'DROPPING' | 'BOTH';
}

export interface RouteFaqView {
  question: string;
  answer: string;
}

export interface RoutePageView {
  name: string;
  slug: string;
  origin: string;
  destination: string;
  distanceKm: number | null;
  durationHours: number | null;
  operatorCount: number;
  lowestFarePaise: number | null;
  busesThisWeek: number;
  operators: string[];
  upcomingTrips: TripSummaryView[];
  boardingPoints: RouteStopView[];
  droppingPoints: RouteStopView[];
  faqs: RouteFaqView[];
}

export interface CityPageView {
  city: CityView;
  popularRoutesFromCity: PopularRouteView[];
  boardingPoints: { id: string; name: string; address: string }[];
}

export interface OperatorPageView {
  id: string;
  name: string;
  slug: string;
  /** Active buses of the operator. */
  fleetSize: number;
  /** Active routes of the operator. */
  routesServed: number;
  amenities: string[];
}

export interface PublicOfferView {
  code: string;
  title: string;
  description: string;
  validTill: string;
  terms: string[];
}

export interface PublicBannerView {
  id: string;
  title: string;
  subtitle: string;
  buttonText: string;
  linkType: string;
  linkValue: string;
  colourStyle: string;
  imageUrl: string | null;
  desktopImageUrl: string | null;
  code?: string;
}

export interface FaqView {
  id: string;
  question: string;
  answer: string;
  category: string;
  order: number;
  status: 'PUBLISHED' | 'DRAFT';
  updatedAt: string | null;
}

export interface PublicPageView {
  key: string;
  title: string;
  body: string;
  updatedAt: string | null;
}

export interface ContactView {
  configured: boolean;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  hours: string;
  emergency: string;
  updatedAt: string | null;
}

/** A boarding or dropping point of the route that has map coordinates. */
export interface JourneyStop {
  name: string;
  arrived: boolean;
  latitude: number;
  longitude: number;
  etaMinutes?: number;
}

/** POST /public/track (PNR and phone). */
export interface TrackingBookingView {
  found: boolean;
  message?: string;
  pnr?: string;
  route?: { from: string; to: string };
  operator?: string;
  busType?: string;
  departureAt?: string;
  status?: string;
  latitude?: number;
  longitude?: number;
  lastSeenSecondsAgo?: number;
  isLive?: boolean;
  etaMinutes?: number;
  speed?: number;
  delayMinutes?: number;
  nextStopName?: string;
  progressPercent?: number;
  stops?: JourneyStop[];
}

/** GET /public/share/:token (the family view of a shared trip, Phase 5). */
export interface SharedJourneyView {
  busStatus?: string;
  active: boolean;
  message?: string;
  route?: { from: string; to: string };
  status?: string;
  busRegistration?: string;
  latitude?: number;
  longitude?: number;
  speed?: number;
  heading?: number;
  isLive?: boolean;
  delayMinutes?: number;
  nextStopName?: string;
  progressPercent?: number;
  stops?: JourneyStop[];
  /** The road through the stops (Google encoded polyline), when the server has it. */
  routePolyline?: string;
  operatorName?: string;
  lastSeenSecondsAgo?: number;
  etaMinutes?: number;
}

export interface ContactMessageInput {
  name: string;
  mobile: string;
  pnr?: string;
  message: string;
}

export interface PartnerEnquiryInput {
  companyName: string;
  ownerName: string;
  email: string;
  mobile: string;
  city: string;
  fleetSize: number;
}

export interface GuideView {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: 'pilgrimage' | 'commute' | 'weekend-getaway' | 'travel-tips';
  readingTimeMinutes: number;
  publishedAt: string;
  author: string;
  summary: string;
  content: string;
  relatedRouteSlugs: string[];
}
