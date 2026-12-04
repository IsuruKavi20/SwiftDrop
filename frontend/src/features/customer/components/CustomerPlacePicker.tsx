import { useEffect, useRef, useState } from 'react';
import { addressFromGooglePlace, isSriLankanPlace, type CustomerLocationFields, type GooglePlaceAddress } from '../utils/customerLocation';
import s from './CustomerPlacePicker.module.css';

/**
 * Google Maps JavaScript / Places (New) is optional. Without a restricted browser
 * key, the normal manual address inputs still work and server-side pricing
 * continues to use the backend's own Google Routes key.
 */
const browserKey = (import.meta.env.VITE_GOOGLE_MAPS_BROWSER_KEY as string | undefined)?.trim() ?? '';

interface PlaceDetails extends GooglePlaceAddress {
  location?: { lat: () => number; lng: () => number } | null;
  fetchFields(options: { fields: string[] }): Promise<void>;
}
interface PlaceSelectEvent extends Event {
  placePrediction?: { toPlace(): PlaceDetails };
}
interface AutocompleteElement extends HTMLElement {
  includedRegionCodes: string[];
  placeholder: string;
}
interface MapInstance {
  setCenter(location: { lat: number; lng: number }): void;
  setZoom(zoom: number): void;
}
interface MapsApi {
  importLibrary(name: string): Promise<unknown>;
}
interface GoogleWindow extends Window {
  google?: { maps?: MapsApi };
  __swiftDropCustomerMapsReady?: () => void;
}

type PlacesLib = { PlaceAutocompleteElement: new () => AutocompleteElement };
type MapLib = { Map: new (element: HTMLElement, options: Record<string, unknown>) => MapInstance };
let loader: Promise<MapsApi> | null = null;

function loadMaps(): Promise<MapsApi> {
  if (!browserKey) return Promise.reject(new Error('Google Maps browser key is missing.'));
  const w = window as GoogleWindow;
  if (w.google?.maps?.importLibrary) return Promise.resolve(w.google.maps);
  if (loader) return loader;
  loader = new Promise<MapsApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.async = true;
    script.id = 'swiftdrop-customer-maps';
    script.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({
      key: browserKey, v: 'weekly', loading: 'async', libraries: 'places,maps',
      callback: '__swiftDropCustomerMapsReady', language: 'en', region: 'LK',
    })}`;
    let settled = false;
    const timeout = window.setTimeout(() => fail('Google Maps search did not respond.'), 12000);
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

export function CustomerPlacePicker({ name, address: currentAddress, onSelect }: {
  name: 'pickup' | 'destination';
  address: CustomerLocationFields;
  onSelect: (address: CustomerLocationFields) => void;
}) {
  const widgetHost = useRef<HTMLDivElement>(null);
  const mapHost = useRef<HTMLDivElement>(null);
  const callback = useRef(onSelect);
  useEffect(() => { callback.current = onSelect; }, [onSelect]);
  const [error, setError] = useState('');
  const [selection, setSelection] = useState<{ label: string; address: CustomerLocationFields; point: { lat: number; lng: number } | null } | null>(null);
  const requestNumber = useRef(0);
  const addressMatches = (address: CustomerLocationFields) =>
    (['street', 'city', 'district', 'postalCode'] as const).every(field =>
      address[field].trim() === currentAddress[field].trim());
  const selectedPlace = selection && addressMatches(selection.address) ? selection : null;
  const [ready, setReady] = useState(false);
  const map = useRef<MapInstance | null>(null);
  const label = name === 'pickup' ? 'pickup' : 'delivery';

  useEffect(() => {
    if (!browserKey) return;
    let cancelled = false;
    let widget: AutocompleteElement | null = null;
    let onPlaceSelected: ((event: Event) => void) | null = null;
    let onRequestError: (() => void) | null = null;
    void loadMaps().then(async maps => {
      const places = await maps.importLibrary('places') as PlacesLib;
      if (cancelled || !widgetHost.current) return;
      widget = new places.PlaceAutocompleteElement();
      widget.includedRegionCodes = ['lk'];
      widget.placeholder = `Search ${label} address in Sri Lanka`;
      widget.setAttribute('aria-label', `Search ${label} address on Google Maps`);
      onPlaceSelected = event => {
        const request = ++requestNumber.current;
        const place = (event as PlaceSelectEvent).placePrediction?.toPlace();
        if (!place) return;
        setSelection(null);
        setError('');
        void place.fetchFields({ fields: ['formattedAddress', 'addressComponents', 'location'] })
          .then(() => {
            if (cancelled || request !== requestNumber.current) return;
            if (!isSriLankanPlace(place)) {
              setError('Please choose an address in Sri Lanka.');
              return;
            }
            const address = addressFromGooglePlace(place);
            if (!address.street) {
              setError('Google could not find a street address. Enter it manually below.');
              return;
            }
            callback.current(address);
            const point = place.location ? { lat: place.location.lat(), lng: place.location.lng() } : null;
            setSelection({ label: place.formattedAddress ?? address.street, address, point });
            if (!address.city || !address.district) {
              setError('Check the City and District fields below. Google did not identify both.');
            }
          })
          .catch(() => { if (!cancelled && request === requestNumber.current) setError('Could not read that Google location. Please enter the address manually.'); });
      };
      widget.addEventListener('gmp-select', onPlaceSelected);
      onRequestError = () => setError('Google address search failed. Check your browser key and billing, or enter the address manually.');
      widget.addEventListener('gmp-requesterror', onRequestError);
      widgetHost.current.replaceChildren(widget);
      setReady(true);
    }).catch(() => { if (!cancelled) setError('Map search is unavailable. You can still enter the address manually.'); });
    return () => {
      cancelled = true;
      requestNumber.current++;
      if (widget && onPlaceSelected) widget.removeEventListener('gmp-select', onPlaceSelected);
      if (widget && onRequestError) widget.removeEventListener('gmp-requesterror', onRequestError);
      widget?.remove();
    };
  }, [label]);

  useEffect(() => {
    if (!selectedPlace?.point || !mapHost.current) { map.current = null; return; }
    let cancelled = false;
    void loadMaps().then(async maps => {
      const { Map } = await maps.importLibrary('maps') as MapLib;
      if (cancelled || !mapHost.current) return;
      if (!map.current) {
        map.current = new Map(mapHost.current, {
          center: selectedPlace.point, zoom: 15, disableDefaultUI: true, zoomControl: true,
          mapTypeControl: false, streetViewControl: false, clickableIcons: false,
        });
      } else {
        map.current.setCenter(selectedPlace.point!);
        map.current.setZoom(15);
      }
    }).catch(() => { if (!cancelled) setError('Map preview unavailable. The selected address was still added below.'); });
    return () => { cancelled = true; };
  }, [selectedPlace]);

  return <div className={s.picker} data-testid={`customer-${name}-map-picker`}>
    <strong>Find {label} on Google Maps <span className={s.optional}>(optional)</span></strong>
    {!browserKey ? <p className={s.hint}>Google address search is not configured in this browser. Enter the address manually below; backend road-distance pricing is configured separately.</p>
      : <>
        {/* Google's widget is inserted into this div by hand, so React must render no children inside it:
            replaceChildren() would remove them behind React's back and crash the page on the next render. */}
        <div className={s.autocomplete} ref={widgetHost} aria-busy={!ready}/>
        {!ready && !error && <p className={s.hint}>Loading Google address search…</p>}
        {selectedPlace && <div className={s.selection} role="status">
          <span><strong>Selected address:</strong> {selectedPlace.label}</span>
          <span className={s.hint}>Check the street, city and district below. The backend calculates the final road distance.</span>
        </div>}
        {selectedPlace?.point && <div className={s.mapWrap}>
          <div className={s.map} ref={mapHost} aria-label={`Map preview of ${label} location`}/>
          <span className={s.mapPin} aria-hidden="true">●</span>
        </div>}
      </>}
    {error && <p className={s.warning} role="status">{error}</p>}
  </div>;
}
