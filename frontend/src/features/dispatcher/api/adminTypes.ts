import type { CourierAvailability, DeliveryType } from './dispatcherTypes';

/**
 * Shapes for the admin screens. Users, roles and merchant applications live in the auth service
 * (docs/auth-api/admin.md, merchants.md); courier profiles in the backend's dispatcher module (courier table);
 * published prices and zones in the backend (/api/admin/pricing, /api/admin/zones).
 */

/**
 * Roles an admin hands out. The auth service also knows DISPATCHER, but in SwiftDrop admins do the dispatch work,
 * so it is not offered here.
 */
export type AdminRole = 'CUSTOMER' | 'MERCHANT' | 'COURIER' | 'ADMIN';

/** One person in the auth service (GET /api/v1/admin/users/{userId}, GET /api/v1/admin/access-review). */
export interface AdminUser {
  id: string;
  name: string;
  email: string;
  roles: AdminRole[];
  /** False once an admin blocked the person (POST .../block); they can't log in until unblocked. */
  active: boolean;
}

export type MerchantApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SUSPENDED';

/** The only reasons the auth service accepts when rejecting a merchant application (any other value: 400). */
export const MERCHANT_REJECT_REASONS = ['INCOMPLETE_INFORMATION', 'UNVERIFIABLE_BUSINESS', 'NOT_ELIGIBLE', 'OTHER'] as const;
export type MerchantRejectReason = (typeof MERCHANT_REJECT_REASONS)[number];

export type CourierApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

/** A courier role application (POST /api/v1/me/role-applications, GET /api/v1/admin/role-applications?role=COURIER). */
export interface CourierApplication {
  applicationId: string;
  userId: string;
  applicantName: string;
  applicantEmail: string;
  role: string;
  status: CourierApplicationStatus;
  note: string | null;
  phoneNumber: string;
  vehicleType: string;
  vehicleNumber: string;
  preferredZone: string;
  additionalNote: string;
  submittedAt: string;
  decidedAt: string | null;
  /** Decision reason shown to applicant on rejection. */
  reason: string | null;
}

export interface CourierApprovalProfileInput {
  phoneNumber: string;
  vehicleType: string;
  vehicleNumber: string;
  assignedZone: string;
}

export interface CourierDecisionResult {
  provisioned: boolean;
  warning?: string;
}

/** A merchant application (POST /api/v1/merchants/application, GET /api/v1/admin/merchants). */
export interface MerchantApplication {
  merchantId: string;
  businessName: string;
  registrationNumber: string;
  website: string | null;
  applicantName: string;
  applicantEmail: string;
  submittedAt: string;
  status: MerchantApplicationStatus;
  decidedAt: string | null;
  /** Why it was rejected (required for REJECT). */
  reason: string | null;
}

/**
 * A courier's work profile (GET /api/dispatcher/couriers). Name, account state and roles come from the person
 * (identity's AppUser); the email is read from the auth service and is empty when it can't be read.
 */
export interface CourierProfile {
  courierId: number;
  userId: string;
  name: string;
  email: string;
  phoneNumber: string;
  vehicleType: string | null;
  vehicleNumber: string | null;
  availability: CourierAvailability;
  activeDeliveries: number;
  /** False once the account is blocked in the auth service. */
  accountActive: boolean;
  /** False once the Courier role is taken away in the auth service. */
  courierRole: boolean;
}

export interface CourierProfileInput {
  phoneNumber: string;
  vehicleType: string;
  vehicleNumber: string;
  availability: CourierAvailability;
}

export interface DeliveryZone {
  id: number;
  name: string;
  code: string;
  districts: string[];
  active: boolean;
}

export type DeliveryZoneInput = Omit<DeliveryZone, 'id'>;

/**
 * The tariff CustomerPricingService quotes with (swiftdrop.customer.pricing.* settings), in LKR except includedKm.
 * Fee = distanceBase (first includedKm of road distance) + perKm × km after that + weight + surcharge. The road
 * distance comes from Google Maps; when it can't be found, the district bases replace the distance part.
 */
export interface PricingRates {
  distanceBase: number;
  /** The km of road distance the base fee covers. */
  includedKm: number;
  perKm: number;
  sameDistrictBase: number;
  otherDistrictBase: number;
  /** Charged for each kg of total parcel weight above the first kg. */
  additionalKg: number;
  expressSurcharge: number;
  sameDaySurcharge: number;
}

/** GET /api/admin/pricing. Version 0: nothing published yet, the server's settings apply (no date or publisher). */
export interface PublishedPricing {
  version: number;
  publishedAt: string | null;
  /** The admin who published it. */
  publishedBy?: string | null;
  rates: PricingRates;
}

export interface QuoteRequest {
  /** Road distance in km; undefined = unknown, so the district bases apply. */
  distanceKm?: number;
  pickupDistrict: string;
  destinationDistrict: string;
  totalWeightKg: number;
  deliveryType: DeliveryType;
}

/** Same parts as customer.dto.FeeEstimateResponse. */
export interface Quote {
  baseFee: number;
  distanceCharge: number;
  weightCharge: number;
  serviceCharge: number;
  totalFee: number;
}

export interface DayCount {
  /** yyyy-mm-dd, a Sri Lanka day */
  day: string;
  /** Bookings created that day (the backend's report; the sample data leaves it out). */
  bookings?: number;
  delivered: number;
  failedAttempts: number;
}

export interface CourierReport {
  courierId: number;
  name: string;
  delivered: number;
  failedAttempts: number;
  active: number;
}

/** GET /api/admin/reports?days=…: the last days, today included, in Sri Lanka days. */
export interface DeliveryReport {
  /** First and last day (yyyy-mm-dd, both included); the sample data leaves them out. */
  from?: string;
  to?: string;
  bookingsCreated: number;
  delivered: number;
  failedAttempts: number;
  perDay: DayCount[];
  couriers: CourierReport[];
}
