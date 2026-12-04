import type { GooglePlaceAddress, GooglePlaceComponent } from '../utils/customerLocation';

/**
 * Loads Google Maps JavaScript once and gives typed access to the few parts the booking page uses.
 * The browser key is public by design (it ships in the page); Google Cloud restricts it to our sites
 * and to Maps JavaScript, Places (New) and Geocoding. Without a key, every caller falls back to manual entry.
 */
export const browserKey = (import.meta.env.VITE_GOOGLE_MAPS_BROWSER_KEY as string | undefined)?.trim() ?? '';

export interface LatLng { lat: number; lng: number }
interface LatLngObject { lat: () => number; lng: () => number }

export interface PlaceDetails extends GooglePlaceAddress {
  location?: LatLngObject | null;
  fetchFields(options: { fields: string[] }): Promise<void>;
}
export interface PlacePrediction {
  placeId: string;
  text: { text: string };
  toPlace(): PlaceDetails;
}
interface PlacesLib {
  AutocompleteSessionToken: new () => object;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions(request: Record<string, unknown>): Promise<{ suggestions: { placePrediction?: PlacePrediction | null }[] }>;
  };
}
interface GeocoderResult {
  formatted_address: string;
  address_components: { long_name: string; short_name: string; types: string[] }[];
  geometry: { location: LatLngObject };
}
interface GeocodingLib {
  Geocoder: new () => { geocode(request: Record<string, unknown>): Promise<{ results: GeocoderResult[] }> };
}
export interface MapInstance {
  setCenter(location: LatLng): void;
  setZoom(zoom: number): void;
  addListener(event: string, handler: (e: { latLng?: LatLngObject | null }) => void): { remove(): void };
}
export interface MarkerInstance {
  setPosition(location: LatLng | null): void;
  setMap(map: MapInstance | null): void;
  setDraggable(draggable: boolean): void;
  addListener(event: string, handler: (e: { latLng?: LatLngObject | null }) => void): { remove(): void };
}
interface MapLib { Map: new (element: HTMLElement, options: Record<string, unknown>) => MapInstance }
interface MarkerLib { Marker: new (options: Record<string, unknown>) => MarkerInstance }
interface MapsApi { importLibrary(name: string): Promise<unknown> }
interface GoogleWindow extends Window {
  google?: { maps?: MapsApi };
  __swiftDropCustomerMapsReady?: () => void;
}

const LOAD_TIMEOUT_MS = 12000;
let loader: Promise<MapsApi> | null = null;

export function loadMaps(): Promise<MapsApi> {
  if (!browserKey) return Promise.reject(new Error('Google Maps browser key is missing.'));
  const w = window as GoogleWindow;
  if (w.google?.maps?.importLibrary) return Promise.resolve(w.google.maps);
  if (loader) return loader;
  loader = new Promise<MapsApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.async = true;
    script.id = 'swiftdrop-customer-maps';
    script.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({
      key: browserKey, v: 'weekly', loading: 'async', libraries: 'places,maps,geocoding,marker',
      callback: '__swiftDropCustomerMapsReady', language: 'en', region: 'LK',
    })}`;
    let settled = false;
    const timeout = window.setTimeout(() => fail('Google Maps did not respond.'), LOAD_TIMEOUT_MS);
    function fail(reason: string) {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      delete w.__swiftDropCustomerMapsReady;
      script.remove();
      loader = null;
      reject(new Error(reason));
    }
    w.__swiftDropCustomerMapsReady = () => {
      if (settled) return;
      if (!w.google?.maps?.importLibrary) { fail('Google Maps did not become available.'); return; }
      settled = true;
      window.clearTimeout(timeout);
      delete w.__swiftDropCustomerMapsReady;
      resolve(w.google.maps);
    };
    script.onerror = () => fail('Google Maps could not load.');
    document.head.appendChild(script);
  });
  return loader;
}

export const places = async () => (await loadMaps()).importLibrary('places') as Promise<PlacesLib>;
export const mapLib = async () => (await loadMaps()).importLibrary('maps') as Promise<MapLib>;
export const markerLib = async () => (await loadMaps()).importLibrary('marker') as Promise<MarkerLib>;

export const toPoint = (value: LatLngObject): LatLng => ({ lat: value.lat(), lng: value.lng() });

/** A geocoder answer in the same shape as a Places answer, so one address parser serves both. */
export interface GeocodedPlace extends GooglePlaceAddress { point: LatLng }

function asPlace(result: GeocoderResult): GeocodedPlace {
  const addressComponents: GooglePlaceComponent[] = result.address_components.map(part => ({
    longText: part.long_name, shortText: part.short_name, types: part.types,
  }));
  return { formattedAddress: result.formatted_address, addressComponents, point: toPoint(result.geometry.location) };
}

/** Google refused the lookup (e.g. Geocoding API not enabled for the key): not the customer's fault. */
export class GeocodingUnavailable extends Error {}

async function geocode(request: Record<string, unknown>): Promise<GeocodedPlace | null> {
  const { Geocoder } = await (await loadMaps()).importLibrary('geocoding') as GeocodingLib;
  try {
    const { results } = await new Geocoder().geocode({ ...request, region: 'LK', language: 'en' });
    return results.length ? asPlace(results[0]) : null;
  } catch (error) {
    // The JS API rejects instead of returning an empty list when nothing is there (the sea, a typo).
    if ((error as { code?: string }).code === 'ZERO_RESULTS') return null;
    throw new GeocodingUnavailable(error instanceof Error ? error.message : 'Geocoding failed');
  }
}

/** Point → address (map click or pin drag). */
export const addressAt = (point: LatLng) => geocode({ location: point });

/** Typed or saved address → point. Restricted to Sri Lanka. */
export const pointFor = (text: string) => geocode({ address: text, componentRestrictions: { country: 'LK' } });
