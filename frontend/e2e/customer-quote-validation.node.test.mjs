// Customer-only fast, dependency-free contract checks (Node.js 22+ with type stripping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isUsableFeeEstimate, bookingPriceChanged } from '../src/features/customer/utils/customerLocation.ts';

const quote = {
  currency: 'LKR', distanceKm: 36.5,
  routeFrom: 'Negombo, Gampaha District, Sri Lanka', routeTo: 'Colombo, Colombo District, Sri Lanka',
  baseFee: 250, distanceCharge: 189, weightCharge: 0, serviceCharge: 0,
  totalFee: 439, explanation: 'Google Maps road distance',
};
test('accepts a coherent Google Maps fee and a coherent district fallback', () => {
  assert.equal(isUsableFeeEstimate(quote), true);
  assert.equal(isUsableFeeEstimate({ ...quote, distanceKm: null, distanceCharge: 0, baseFee: 650, totalFee: 650 }), true);
});
test('rejects missing, NaN or infinite road distances and totals (no NaN UI)', () => {
  for (const distanceKm of [undefined, NaN, Infinity, -5, '36.5']) {
    assert.equal(isUsableFeeEstimate({ ...quote, distanceKm }), false);
  }
  for (const totalFee of [undefined, NaN, Infinity, -5, '439']) {
    assert.equal(isUsableFeeEstimate({ ...quote, totalFee }), false);
  }
});
test('rejects contradictory fare breakdowns and false fallback distance charges', () => {
  assert.equal(isUsableFeeEstimate({ ...quote, totalFee: 900 }), false);
  assert.equal(isUsableFeeEstimate({ ...quote, distanceKm: null }), false);
  assert.equal(isUsableFeeEstimate({ ...quote, routeFrom: '' }), false);
});
test('price changes are detected only for real saved amounts', () => {
  assert.equal(bookingPriceChanged(439, 439), false);
  assert.equal(bookingPriceChanged(439, 560), true);
});
