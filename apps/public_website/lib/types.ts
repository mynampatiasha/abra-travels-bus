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
  id: string;
  name: string;
  slug: string;
  origin: string;
  destination: string;
  distanceKm: number;
  durationHours: number;
  busesThisWeek: number;
  minFarePaise: number;
  active: boolean;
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
  distanceKm: number;
  durationHours: number;
  operatorCount: number;
  lowestFarePaise: number;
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
  rating: number;
  reviewCount: number;
  fleetSize: number;
  routesServed: number;
  description: string;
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

export interface TrackingBookingView {
  pnr: string;
  status: string;
  route: string;
  operator: string;
  bus: string;
  departureAt: string;
  liveLocation?: {
    x: number;
    y: number;
    state: string;
    progress: number;
    ping: string;
  } | null;
}

export interface SharedJourneyView {
  token: string;
  customerFirstName: string;
  status: 'ACTIVE' | 'EXPIRED';
  route: string;
  operator: string;
  bus: string;
  departureAt: string;
  liveLocation?: {
    x: number;
    y: number;
    state: string;
    progress: number;
    ping: string;
  } | null;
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
