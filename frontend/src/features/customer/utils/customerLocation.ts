/**
 * Translate Google Places address components into the existing SwiftDrop booking DTO.
 * Google often provides provinces instead of districts in Sri Lanka, so we never
 * treat administrative_area_level_1 as a district automatically.
 */
export interface GooglePlaceComponent {
  longText: string;
  shortText?: string;
  types: string[];
}

export interface GooglePlaceAddress {
  formattedAddress?: string | null;
  addressComponents?: GooglePlaceComponent[] | null;
}

export interface CustomerLocationFields {
  street: string;
  city: string;
  district: string;
  postalCode: string;
}

const DISTRICTS = [
  'Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo', 'Galle', 'Gampaha',
  'Hambantota', 'Jaffna', 'Kalutara', 'Kandy', 'Kegalle', 'Kilinochchi',
  'Kurunegala', 'Mannar', 'Matale', 'Matara', 'Monaragala', 'Mullaitivu',
  'Nuwara Eliya', 'Polonnaruwa', 'Puttalam', 'Ratnapura', 'Trincomalee', 'Vavuniya',
] as const;

export function canonicalDistrict(raw: string): string {
  const cleaned = raw.replace(/\s+(district|di(?:strict)?\.)$/i, '').trim();
  return DISTRICTS.find(d => d.toLowerCase() === cleaned.toLowerCase()) ?? '';
}

export function isSriLankanPlace(address: GooglePlaceAddress): boolean {
  const country = address.addressComponents?.find(part => part.types.includes('country'));
  if (country) return country.shortText?.toUpperCase() === 'LK' || /^sri lanka$/i.test(country.longText);
  // If Google doesn't supply a country, don't assume that the result is in Sri Lanka.
  return false;
}

export function addressFromGooglePlace(place: GooglePlaceAddress): CustomerLocationFields {
  const components = place.addressComponents ?? [];
  const get = (type: string): string => components.find(item => item.types.includes(type))?.longText?.trim() ?? '';
  const city = get('locality') || get('postal_town') || get('administrative_area_level_3') ||
    get('sublocality_level_1') || get('sublocality');
  const district = canonicalDistrict(get('administrative_area_level_2')) || canonicalDistrict(city);
  const route = [get('street_number'), get('route')].filter(Boolean).join(' ').trim();
  const street = route || get('premise') || get('point_of_interest') ||
    (place.formattedAddress?.split(',')[0]?.trim() ?? '');
  return {
    street,
    city,
    district,
    postalCode: get('postal_code'),
  };
}

/** Only the server is trusted to calculate prices; check its saved price before confirmation. */
export function bookingPriceChanged(estimated: number, saved: number | null | undefined): boolean {
  return saved != null && Number.isFinite(saved) && Math.abs(estimated - saved) > 0.009;
}


/**
 * The Customer UI must not confirm a booking based on a malformed quote.
 * Validating the response here guards against NaN/undefined amounts and missing
 * distance data without inventing a distance or overriding server pricing.
 */
export function isUsableFeeEstimate(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const quote = value as Record<string, unknown>;
  if (quote.currency !== 'LKR') return false;
  const amounts = ['baseFee', 'distanceCharge', 'weightCharge', 'serviceCharge', 'totalFee'] as const;
  if (!amounts.every(key => {
    const amount = quote[key];
    return typeof amount === 'number' && Number.isFinite(amount) && amount >= 0;
  })) return false;
  if (quote.distanceKm !== null &&
      (typeof quote.distanceKm !== 'number' || !Number.isFinite(quote.distanceKm) || quote.distanceKm < 0)) {
    return false;
  }
  if (quote.distanceKm === null && quote.distanceCharge !== 0) return false;
  if (typeof quote.routeFrom !== 'string' || !quote.routeFrom.trim() ||
      typeof quote.routeTo !== 'string' || !quote.routeTo.trim() ||
      typeof quote.explanation !== 'string') return false;
  const parts = amounts.slice(0, 4).reduce((sum, key) => sum + (quote[key] as number), 0);
  return Math.abs(parts - (quote.totalFee as number)) < 0.02;
}
