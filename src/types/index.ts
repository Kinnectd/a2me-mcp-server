export interface AuthContext {
  userId: string;
  displayName: string;
  isAuthenticated: boolean;
}

export interface FamilyMember {
  personId: string;
  displayName: string;
  relationshipLabel: string;
  birthdayMonthDay: string | null;
  profilePhotoUrl: string | null;
  isManagedAccount: boolean;
  isLegacyAccount: boolean;
}

/**
 * A family member enriched with the non-sensitive context fields used to compose profiles and
 * message/birthday-card suggestions (interests + a short bio). Kept internal to the data layer —
 * the public `get_family_members` tool still returns the redacted {@link FamilyMember}. Never
 * carries contact info (email/phone/address) or a birth year.
 */
export interface FamilyMemberDetail extends FamilyMember {
  interests: string[];
  bioSummary: string | null;
  /** Gendered kinship word when gender is on record (else the neutral word). Internal: used only
   * to narrow "grandma"-style lookups, never returned as a fact about the person. */
  genderedLabel?: string | null;
  /** A quiet placeholder (imported, unclaimed living relative). Never surfaced: no dates, no facts. */
  isQuietPlaceholder?: boolean;
}

/** A date on record with the precision the member gave it (a year alone, month and year, or a full day). */
export interface PartnershipDate {
  /** ISO yyyy-MM-dd; for YEAR precision the month/day are placeholders and must never be shown. */
  date: string;
  precision: 'DAY' | 'MONTH' | 'YEAR';
}

/** One partnership of a person as kinnectd-api returned it for a viewer (already privacy-filtered). */
export interface PartnershipRecord {
  partnerId: string;
  partnerName: string;
  partnerDeceased: boolean;
  partnerType: 'MARRIED' | 'ENGAGED' | 'DATING' | 'DIVORCED' | string;
  /** DIVORCED, or an end date recorded, or a legacy ended_at. */
  ended: boolean;
  dating: PartnershipDate | null;
  engaged: PartnershipDate | null;
  married: PartnershipDate | null;
  /** The recorded end date, only when the API returned one. */
  endedOn: PartnershipDate | null;
  facts: {
    togetherYears?: number | null;
    marriedYears?: number | null;
    marriedFromYear?: number | null;
    marriedToYear?: number | null;
    marriedDurationYears?: number | null;
    pastTense?: boolean;
  } | null;
}

export interface FamilyDate {
  date: string;
  type: 'birthday' | 'anniversary' | 'event';
  title: string;
  relatedPersonIds: string[];
  relationshipLabels: string[];
  daysUntil: number;
}

export interface FamilyActivity {
  activityId: string;
  type: 'post' | 'photo' | 'video' | 'birthday_card' | 'event';
  authorDisplayName: string;
  createdAt: string;
  summary: string;
  mediaCount: number;
  visibility: string;
}

export interface PersonProfile {
  personId: string;
  displayName: string;
  relationshipLabel: string;
  birthdayMonthDay: string | null;
  bioSummary: string | null;
  knownInterests: string[];
  importantDates: { label: string; date: string }[];
  recentActivitySummary: string | null;
}

export interface RelationshipResult {
  personA: { personId: string; displayName: string };
  personB: { personId: string; displayName: string };
  relationshipLabel: string;
  relationshipPathSummary: string;
}

export interface BirthdayCardContext {
  recipientName: string;
  birthdayMonthDay: string | null;
  relationshipToUser: string;
  recentMemories: string[];
  knownInterests: string[];
  suggestedToneOptions: string[];
  existingContributorCount: number | null;
}

export interface PersonMatch {
  personId: string;
  displayName: string;
  relationshipLabel: string;
  confidence: number;
}

export interface FamilyMemberSearchResult {
  matches: PersonMatch[];
  ambiguous: boolean;
  suggestion: string | null;
}

/** An upcoming event the user hosts or is invited to (compact, redacted). */
export interface UpcomingEvent {
  eventId: string;
  title: string;
  startTime: string;
  endTime: string;
  /** Venue name/alias only — never a street address. */
  location: string | null;
  eventType: string;
  /** 'HOSTING' when the user owns/co-hosts; otherwise their guest RSVP, or null if unknown. */
  myRsvpStatus: string | null;
  rsvpCounts: { attending: number; tentative: number; declined: number; invited: number };
}

/** One trip from GET /trips/mine, reduced to what the trip tools need. */
export interface TripSummary {
  tripId: string;
  title: string;
  destination: string | null;
  startDate: string;
  endDate: string;
  status: string;
  myRole: string | null;
}

export interface TripRosterEntry {
  displayName: string;
  role: string;
  rsvpStatus: string;
}

export interface TripTravelDetail {
  displayName: string;
  arrival: {
    flightNumber: string | null;
    airline: string | null;
    origin: string | null;
    destination: string | null;
    departsAt: string | null;
    arrivesAt: string | null;
  } | null;
  departure: {
    flightNumber: string | null;
    airline: string | null;
    origin: string | null;
    destination: string | null;
    departsAt: string | null;
    arrivesAt: string | null;
  } | null;
  lodging: string | null;
  notes: string | null;
}

export interface TripItineraryItem {
  title: string;
  startTime: string;
  endTime: string;
  location: string | null;
}

/** One lodging stay from the trip's "My Travel Plans" (GET /trips/{id}/travel). No street address,
 * booking link, confirmation code or note is exposed. */
export interface TripStay {
  displayName: string;
  /** Free-text lodging name as the member typed it (e.g. "Slopeside cabin"). */
  name: string | null;
  lodgingType: string;
  status: string | null;
  checkIn: string | null;
  checkOut: string | null;
}

/** One travel leg (flight, train, drive, ...) from GET /trips/{id}/travel. */
export interface TripTravelLeg {
  displayName: string;
  mode: string;
  status: string;
  carrier: string | null;
  serviceNumber: string | null;
  from: string | null;
  to: string | null;
  /** Instants; render in `fromZone` / `toZone` (venue-local), not viewer-local. */
  departAt: string | null;
  arriveAt: string | null;
  fromZone: string | null;
  toZone: string | null;
}

/** A shared, RSVP-able trip activity (GET /trips/{id}/activities). */
export interface TripActivity {
  title: string;
  startsAt: string | null;
  zone: string | null;
  note: string | null;
  createdBy: string;
  going: number;
  maybe: number;
  cantGo: number;
  attendees: { displayName: string; status: string }[];
}

export interface TripOverview {
  trip: TripSummary & { description: string | null; participantCount?: number | null };
  roster: TripRosterEntry[];
  /** Invited-but-not-yet-joined, emails masked for privacy. */
  pendingInvites: { maskedEmail: string; status: string }[];
  /** Legacy per-person flight/lodging details (GET /trips/{id}/travel-details). */
  travelDetails: TripTravelDetail[];
  /** Lodging stays added on the trip's travel page, per person. */
  stays: TripStay[];
  /** Travel legs added on the trip's travel page, per person. */
  travelLegs: TripTravelLeg[];
  /** Shared trip activities (e.g. "Family dinner at the lodge"). */
  activities: TripActivity[];
  itinerary: TripItineraryItem[];
}

/** A person's life story: approved narrative chapters, or recent answers as fallback. */
export interface LifeStoryResult {
  subjectName: string;
  kind: 'narrative' | 'answers';
  chapters: { heading: string; content: string }[];
  answers: { question: string; answer: string; answeredBy: string; date: string | null }[];
  progressSummary: string | null;
}

export interface StoryQuestionsResult {
  subjectName: string;
  progressSummary: string | null;
  questionsByCategory: { category: string; questions: string[] }[];
}

export interface WishlistSummary {
  title: string;
  description: string | null;
  items: {
    name: string;
    note: string | null;
    url: string | null;
    /** Free text exactly as the member entered it (e.g. "40", "$24.99", "24.99 GBP"); the API has no
     * separate currency field, so an unmarked number has no known currency. */
    priceEstimate: string | null;
    /** The member marked this "Most wanted" (API priority >= 4). */
    mostWanted: boolean;
    /** Givers only ("nothing left to get"). Never present when the list is the viewer's own. */
    isPurchased?: boolean;
  }[];
}

/** A feed post reduced to the fields keyword search needs (content stays server-redacted). */
export interface FeedPost {
  postId: string;
  authorDisplayName: string;
  content: string;
  createdAt: string;
  hasMedia: boolean;
}

export interface MessageContext {
  resolvedPerson: PersonMatch;
  relationshipToUser: string;
  occasion: string;
  relevantContext: string[];
  suggestedMessageAngles: string[];
  privacyNotes: string[];
}
