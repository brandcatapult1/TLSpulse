// Client-safe shapes shared by API routes and UI.
export type ShootType = "SOCIAL_MEDIA" | "REAL_TIME_VISIT";
export type ShootStatus = "PLANNED" | "RESCHEDULED" | "CANCELLED" | "DATE_HOLD" | "BACKDATED_RESCHEDULED";
export type RequestStatus = "PENDING" | "APPROVED" | "REJECTED";
export type RescheduleRequestDTO = {
  id: string;
  shootId: string;
  brandName: string;
  shootType: ShootType;
  from: { date: string; startTime: string | null; endTime: string | null };
  to: { date: string; startTime: string | null; endTime: string | null };
  /** Where the booking is now; may differ from `from` if it was changed after the request. */
  current: { date: string; startTime: string | null; endTime: string | null; status: ShootStatus };
  reason: string;
  status: RequestStatus;
  requestedBy: string;
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
};
export type Engagement = "INTERNAL" | "EXTERNAL";
export type ActiveState = "ACTIVE" | "INACTIVE";

export type AssignedResource = { id: string; name: string; role: string; teamName: string };

export type ShootDTO = {
  id: string;
  brandId: string;
  brandName: string;
  shootType: ShootType;
  date: string; // YYYY-MM-DD
  startTime: string | null; // HH:MM, 24h, IST
  endTime: string | null;
  location: string | null;
  /** Optional Google Maps pin. */
  locationLat?: number | null;
  locationLng?: number | null;
  locationPlaceId?: string | null;
  status: ShootStatus;
  /** An Admin added it after its date had passed. Internal only: never sent to public pages. */
  addedBackDated?: boolean;
  notes?: string | null; // never present on the public calendar
  resources: AssignedResource[];
};

export type BrandDTO = { id: string; name: string; companyGroup: string | null; status: ActiveState; createdAt: string };
export type TeamDTO = { id: string; name: string; type: Engagement; status: ActiveState; memberCount?: number };
export type ResourceDTO = {
  id: string;
  name: string;
  role: string;
  teamId: string;
  teamName: string;
  email: string | null;
  phone: string | null;
  teamType: Engagement; // Internal/External comes from the team
  status: ActiveState;
  shootsThisMonth?: number;
  /** Admin-only: the resource's own view-only login, if any. */
  login?: { id: string; email: string; status: ActiveState; mustChangePw: boolean; lastLoginAt: string | null } | null;
};

export type ResourceConflict = {
  resourceId: string;
  resourceName: string;
  /** clash = same person, overlapping times (blocks saving). sameVisit = overlapping but same
   *  brand + location, so the crew may be shared. untimed/sameDay only warn. */
  severity: "clash" | "untimed" | "sameDay" | "sameVisit";
  /** Why a clash isn't covered by the same-brand-and-location exception. */
  reason?: "differentBrand" | "sameType" | "differentLocation" | "noLocation";
  shoot: { id: string; brandName: string; shootType: ShootType; location: string | null; locationPlaceId?: string | null; startTime: string | null; endTime: string | null };
};

export type ConflictReport = {
  dateShoots: { id: string; brandName: string; startTime: string | null; shootType: ShootType }[];
  resourceConflicts: ResourceConflict[];
};
