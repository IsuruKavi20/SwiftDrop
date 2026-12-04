import { test, expect } from '@playwright/test';
import {
  addressFromGooglePlace, bookingPriceChanged, canonicalDistrict, isSriLankanPlace,
} from '../src/features/customer/utils/customerLocation';

test.describe('Customer Google Places address mapping', () => {
  test('keeps Sri Lankan district (not province) when completing an address', () => {
    const place = {
      formattedAddress: '25 Main Street, Negombo, Sri Lanka',
      addressComponents: [
        { longText: '25', types: ['street_number'] },
        { longText: 'Main Street', types: ['route'] },
        { longText: 'Negombo', types: ['locality'] },
        { longText: 'Gampaha District', types: ['administrative_area_level_2'] },
        { longText: 'Western Province', types: ['administrative_area_level_1'] },
        { longText: '11500', types: ['postal_code'] },
        { longText: 'Sri Lanka', shortText: 'LK', types: ['country'] },
      ],
    };
    expect(isSriLankanPlace(place)).toBe(true);
    expect(addressFromGooglePlace(place)).toEqual({
      street: '25 Main Street', city: 'Negombo', district: 'Gampaha', postalCode: '11500',
    });
  });

  test('does not pretend a province is a district', () => {
    expect(canonicalDistrict('Western Province')).toBe('');
    expect(canonicalDistrict('Kandy district')).toBe('Kandy');
    const result = addressFromGooglePlace({ addressComponents: [
      { longText: 'Ragama', types: ['locality'] },
      { longText: 'Western Province', types: ['administrative_area_level_1'] },
    ] });
    expect(result.city).toBe('Ragama');
    expect(result.district).toBe('');
  });

  test('rejects countries outside Sri Lanka', () => {
    expect(isSriLankanPlace({ addressComponents: [
      { longText: 'India', shortText: 'IN', types: ['country'] },
    ] })).toBe(false);
  });
});

test.describe('Customer booking price verification', () => {
  test('detects changes between previewed and saved server price', () => {
    expect(bookingPriceChanged(650, 650)).toBe(false);
    expect(bookingPriceChanged(650, 850)).toBe(true);
    expect(bookingPriceChanged(650, null)).toBe(false);
    expect(bookingPriceChanged(650, 650.004)).toBe(false);
  });
});
