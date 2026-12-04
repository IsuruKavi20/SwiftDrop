import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { SavedAddress } from '../api/customerApi';
import { addressFromGooglePlace, canonicalDistrict, isSriLankanPlace, type CustomerLocationFields } from '../utils/customerLocation';
import {
  addressAt, browserKey, GeocodingUnavailable, mapLib, markerLib, places, pointFor, toPoint,
  type GeocodedPlace, type LatLng, type MapInstance, type MarkerInstance, type PlacePrediction,
} from './googleMaps';
import s from './CustomerAddressSearch.module.css';

/**
 * One address input per booking side: saved locations and Google suggestions in one list, plus a map.
 * Picking a saved place, a suggestion, or a point on the map fills the fields below; typing in those fields
 * moves the pin. The last action wins, so the box, the fields and the pin always show the same place.
 */
const SRI_LANKA: LatLng = { lat: 7.8731, lng: 80.7718 };
const SUGGEST_DELAY_MS = 250;
const LOCATE_DELAY_MS = 1000;
const MIN_QUERY = 3;

type Option = { kind: 'saved'; saved: SavedAddress } | { kind: 'google'; prediction: PlacePrediction };
type Props = {
  name: 'pickup' | 'destination';
  address: CustomerLocationFields;
  savedAddresses: SavedAddress[];
  onSelect: (address: CustomerLocationFields) => void;
};

const fieldsKey = (a: CustomerLocationFields) => [a.street, a.city, a.district, a.postalCode].map(v => v.trim()).join('|');
const savedFields = (a: SavedAddress): CustomerLocationFields =>
  ({ street: a.street, city: a.city, district: a.district, postalCode: a.postalCode ?? '' });
const savedText = (a: SavedAddress) => `${a.label} — ${a.street}, ${a.city}`;

export function CustomerAddressSearch({ name, address, savedAddresses, onSelect }: Props) {
  const label = name === 'pickup' ? 'pickup' : 'delivery';
  const listId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [suggestions, setSuggestions] = useState<PlacePrediction[]>([]);
  const [point, setPoint] = useState<LatLng | null>(null);
  const [error, setError] = useState('');
  const [districtHint, setDistrictHint] = useState('');
  const latest = useRef({ address, onSelect });
  useEffect(() => { latest.current = { address, onSelect }; }, [address, onSelect]);
  const applied = useRef(fieldsKey(address));   // the fields this box set last; anything else was typed by hand
  const work = useRef(0);                        // newest async request wins
  const session = useRef<object | null>(null);   // one Google billing session per search
  const [canGeocode, setCanGeocode] = useState(true);
  const geocodeOn = useRef(true);                // same as canGeocode, readable inside map listeners
  const shownPoint = useRef<LatLng | null>(null);
  useEffect(() => { shownPoint.current = point; }, [point]);
  const mapHost = useRef<HTMLDivElement>(null);
  const map = useRef<MapInstance | null>(null);
  const marker = useRef<MarkerInstance | null>(null);

  const needle = query.trim().toLowerCase();
  const savedMatches = savedAddresses.filter(a => !needle || savedText(a).toLowerCase().includes(needle));
  const options: Option[] = [
    ...savedMatches.map(saved => ({ kind: 'saved' as const, saved })),
    ...(needle.length >= MIN_QUERY ? suggestions : []).map(prediction => ({ kind: 'google' as const, prediction })),
  ];

  function checkDistrict(place: GeocodedPlace | null, fields: CustomerLocationFields) {
    const google = place ? addressFromGooglePlace(place).district : '';
    setDistrictHint(google && google !== canonicalDistrict(fields.district) ? google : '');
  }

  function apply(fields: CustomerLocationFields, text: string, at: LatLng | null) {
    applied.current = fieldsKey(fields);
    latest.current.onSelect(fields);
    setQuery(text);
    setOpen(false);
    setSuggestions([]);
    setError('');
    setDistrictHint('');
    if (at) setPoint(at);
  }

  // Google refuses address lookups on a project without billing. Then the map-only extras switch off
  // quietly and the box works like a plain search: suggestions, pick, pin.
  function lookupRefused(error: unknown): boolean {
    if (!(error instanceof GeocodingUnavailable)) return false;
    geocodeOn.current = false;
    setCanGeocode(false);
    return true;
  }

  async function locate(fields: CustomerLocationFields, request: number) {
    if (!browserKey || !geocodeOn.current || !fields.street.trim() || !fields.city.trim()) return;
    try {
      const exact = await pointFor(`${fields.street}, ${fields.city}, ${fields.district}, Sri Lanka`);
      // Many Sri Lankan street addresses are unknown to Google: then at least show the city.
      const place = exact ?? await pointFor(`${fields.city}, Sri Lanka`);
      if (request !== work.current) return;
      if (!place) { setPoint(null); setError('We could not find this address on the map. Check it, or place the pin yourself.'); return; }
      setPoint(place.point);
      checkDistrict(place, fields);
      if (!exact) setError(`Google does not know this street, so the pin is in ${fields.city}. Drag it to the exact place if you like.`);
    } catch (error) {
      if (!lookupRefused(error) && request === work.current) {
        setError('The map cannot look up addresses right now. The address fields still work.');
      }
    }
  }

  function chooseSaved(saved: SavedAddress) {
    const fields = savedFields(saved);
    apply(fields, savedText(saved), null);
    void locate(fields, ++work.current);
  }

  async function chooseGoogle(prediction: PlacePrediction) {
    const request = ++work.current;
    setOpen(false);
    try {
      const place = prediction.toPlace();
      await place.fetchFields({ fields: ['formattedAddress', 'addressComponents', 'location'] });
      session.current = null;
      if (request !== work.current) return;
      if (!isSriLankanPlace(place)) { setError('Please choose an address in Sri Lanka.'); return; }
      const fields = addressFromGooglePlace(place);
      if (!fields.street) { setError('Google could not find a street address. Enter it in the fields below.'); return; }
      apply(fields, place.formattedAddress ?? prediction.text.text, place.location ? toPoint(place.location) : null);
      if (!fields.city || !fields.district) setError('Check the City and District fields below. Google did not give both.');
    } catch {
      if (request === work.current) setError('Could not read that Google place. Please enter the address in the fields below.');
    }
  }

  async function chooseOnMap(at: LatLng) {
    if (!geocodeOn.current) { marker.current?.setPosition(shownPoint.current); return; }
    const request = ++work.current;
    const before = shownPoint.current;   // the map listeners outlive renders, so read the pin from a ref
    setPoint(at);
    // A refused point puts the pin back, so the pin never shows a place the fields do not hold.
    const refuse = (message: string) => { setPoint(before); marker.current?.setPosition(before); setError(message); };
    try {
      const place = await addressAt(at);
      if (request !== work.current) return;
      if (!place || !isSriLankanPlace(place)) { refuse('There is no address there. Please choose a place in Sri Lanka.'); return; }
      const fields = addressFromGooglePlace(place);
      apply(fields, place.formattedAddress ?? fields.street, at);
      if (!fields.city || !fields.district) setError('Check the City and District fields below. Google did not give both.');
    } catch (error) {
      if (request !== work.current) return;
      if (lookupRefused(error)) { setPoint(before); marker.current?.setPosition(before); return; }
      refuse('Map address lookup is not available right now. Please enter the address in the fields below.');
    }
  }

  const choose = (option: Option) => option.kind === 'saved' ? chooseSaved(option.saved) : void chooseGoogle(option.prediction);

  // Google suggestions while typing (debounced; one session token per search).
  useEffect(() => {
    if (!browserKey || !open || needle.length < MIN_QUERY) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void places().then(async lib => {
        session.current ??= new lib.AutocompleteSessionToken();
        const { suggestions: found } = await lib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: query, sessionToken: session.current, includedRegionCodes: ['lk'], language: 'en', region: 'lk',
        });
        if (!cancelled) setSuggestions(found.flatMap(item => item.placePrediction ? [item.placePrediction] : []));
      }).catch(() => { if (!cancelled) setSuggestions([]); });
    }, SUGGEST_DELAY_MS);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [query, needle, open]);

  // Typed by hand in the fields below: forget the box text and move the pin once typing stops.
  useEffect(() => {
    const key = fieldsKey(address);
    if (key === applied.current) return;
    applied.current = key;
    setQuery('');
    setDistrictHint('');
    setError('');
    const request = ++work.current;
    const timer = window.setTimeout(() => void locate(latest.current.address, request), LOCATE_DELAY_MS);
    return () => window.clearTimeout(timer);
    // locate reads the newest values through refs; only a change of the fields should start it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address]);

  // The map: always shown when Google is set up. Click or drag the pin to pick a place.
  useEffect(() => {
    if (!browserKey || !mapHost.current) return;
    let cancelled = false;
    const listeners: { remove(): void }[] = [];
    void Promise.all([mapLib(), markerLib()]).then(([{ Map }, { Marker }]) => {
      if (cancelled || !mapHost.current) return;
      map.current = new Map(mapHost.current, {
        center: SRI_LANKA, zoom: 7, disableDefaultUI: true, zoomControl: true, clickableIcons: false,
      });
      marker.current = new Marker({ map: map.current, draggable: true, title: `Drag to set the ${label} place` });
      listeners.push(map.current.addListener('click', e => { if (e.latLng) void chooseOnMap(toPoint(e.latLng)); }));
      listeners.push(marker.current.addListener('dragend', e => { if (e.latLng) void chooseOnMap(toPoint(e.latLng)); }));
    }).catch(() => { if (!cancelled) setError('The map could not load. You can still enter the address in the fields below.'); });
    return () => {
      cancelled = true;
      listeners.forEach(l => l.remove());
      marker.current?.setMap(null);
      marker.current = null;
      map.current = null;
    };
    // chooseOnMap only uses refs and setters, so the map is built once per box
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [label]);

  useEffect(() => { marker.current?.setDraggable(canGeocode); }, [canGeocode]);

  useEffect(() => {
    if (!map.current || !marker.current) return;
    marker.current.setPosition(point);
    if (point) { map.current.setCenter(point); map.current.setZoom(16); }
  }, [point]);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive(i => Math.min(i + 1, options.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && open && options[active]) { e.preventDefault(); choose(options[active]); }
    else if (e.key === 'Escape') setOpen(false);
  }

  // Without Google there is nothing to search; without saved places too, the fields below are all there is.
  if (!browserKey && savedAddresses.length === 0) return null;

  const optionId = (i: number) => `${listId}-${i}`;
  const showList = open && options.length > 0;
  const placeholder = browserKey ? `Search a ${label} address or pick a saved one` : `Pick a saved ${label} address`;

  return <div className={s.box} data-testid={`customer-${name}-address-search`}>
    <label className={s.title} htmlFor={`${listId}-input`}>Find the {label} address <span className={s.optional}>(or fill the fields below)</span></label>
    <div className={s.combo}>
      <input id={`${listId}-input`} className={s.input} value={query} placeholder={placeholder} autoComplete="off"
        role="combobox" aria-expanded={showList} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? optionId(active) : undefined}
        onChange={e => { setQuery(e.target.value); setOpen(true); setActive(-1); }}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKeyDown}/>
      {showList && <ul id={listId} role="listbox" className={s.list}>
        {options.map((option, i) => {
          const first = i === 0 || options[i - 1].kind !== option.kind;
          const text = option.kind === 'saved' ? savedText(option.saved) : option.prediction.text.text;
          return <li key={option.kind === 'saved' ? `s${option.saved.id}` : `g${option.prediction.placeId}`} id={optionId(i)}
            role="option" aria-selected={i === active} className={`${s.option} ${i === active ? s.active : ''}`}
            data-group={first ? (option.kind === 'saved' ? 'Saved' : 'Google Maps') : undefined}
            onMouseDown={e => { e.preventDefault(); choose(option); }} onMouseEnter={() => setActive(i)}>
            <span aria-hidden="true">{option.kind === 'saved' ? '★' : '📍'}</span> {text}
          </li>;
        })}
      </ul>}
    </div>
    {browserKey && <div className={s.mapWrap}>
      <div className={s.map} ref={mapHost} aria-label={`Map of the ${label} place. Click the map or drag the pin to choose.`}/>
      <span className={s.mapHint}>{canGeocode ? 'Click the map or drag the pin' : 'Search above to place the pin'}</span>
    </div>}
    {districtHint && <p className={s.warning} role="status">
      Google places this in {districtHint} district.{' '}
      <button type="button" className={s.linkButton}
        onClick={() => apply({ ...latest.current.address, district: districtHint }, query, null)}>Use {districtHint}</button>
    </p>}
    {error && <p className={s.warning} role="status">{error}</p>}
  </div>;
}
