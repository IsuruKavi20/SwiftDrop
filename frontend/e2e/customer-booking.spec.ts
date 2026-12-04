import { expect, test, type Page } from '@playwright/test';

/** Customer-only frontend contract tests; mocks auth and backend, does not require a live database. */
const TRACKING_NUMBER = 'SD-CUSTOMER-E2E';
const profile = { id: 7, name: 'Test Customer', email: 'customer@example.com', pictureUrl: null,
  phoneNumber: '0771234567', createdAt: '2026-11-01T10:00:00Z' };
const pickup = { contactName: 'Test Customer', contactPhone: '0771234567', street: '10 Main Street',
  city: 'Negombo', district: 'Gampaha', postalCode: '' };
const destination = { contactName: 'Test Receiver', contactPhone: '0777654321', street: '25 Galle Road',
  city: 'Colombo', district: 'Colombo', postalCode: '' };
const parcels = [{ id: 20, description: 'Documents', weightKg: 1, lengthCm: 30, widthCm: 20, heightCm: 10 }];
const quoted = { currency: 'LKR', distanceKm: 36.5,
  routeFrom: '10 Main Street, Negombo, Gampaha District, Sri Lanka',
  routeTo: '25 Galle Road, Colombo, Colombo District, Sri Lanka',
  baseFee: 250, distanceCharge: 189, weightCharge: 0, serviceCharge: 0,
  totalFee: 439, explanation: 'Distance based on Google Maps and the published tariff.' };

function jwt() {
  const encode = (value: object) => btoa(JSON.stringify(value))
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
    sub: 'e2e-customer', entitlements: ['parcel:read-own', 'parcel:create'],
    exp: Math.floor(Date.now() / 1000) + 3600,
  })}.not-a-real-signature`;
}

async function mockCustomer(page: Page, actualFee = 439) {
  await page.addInitScript(() => sessionStorage.setItem('swiftdrop.refresh', 'e2e-token'));
  await page.route('**/api/v1/auth/refresh', route => route.fulfill({
    status: 200, contentType: 'application/json',
    body: JSON.stringify({ access_token: jwt(), refresh_token: 'rotated-e2e-token', expires_in: 900 }),
  }));
  await page.route('**/api/customers/me', route => route.fulfill({ json: profile }));
  await page.route('**/api/customers/me/addresses', route => route.fulfill({ json: [] }));
  await page.route('**/api/customers/me/deliveries/estimate', route => route.fulfill({ json: quoted }));
  await page.route(/\/api\/customers\/me\/deliveries$/, route => route.fulfill({
    json: { id: 99, trackingNumber: TRACKING_NUMBER, publicTrackingToken: 'public-test',
      deliveryType: 'STANDARD', status: 'PENDING', specialInstructions: null,
      cancellationReason: null, estimatedFee: actualFee, estimatedDeliveryDate: '2026-11-25',
      createdAt: '2026-11-23T10:00:00Z', deliveredAt: null,
      pickup, destination, parcels, trackingEvents: [] },
  }));
  await page.route('**/api/customers/me/deliveries/99/confirm', route => route.fulfill({
    json: { id: 99, trackingNumber: TRACKING_NUMBER, publicTrackingToken: 'public-test',
      deliveryType: 'STANDARD', status: 'CONFIRMED', specialInstructions: null,
      cancellationReason: null, estimatedFee: actualFee, estimatedDeliveryDate: '2026-11-25',
      createdAt: '2026-11-23T10:00:00Z', deliveredAt: null,
      pickup, destination, parcels, trackingEvents: [] },
  }));
}

async function completeBookingForm(page: Page, expectQuote = true) {
  await page.goto('/customer/deliveries/new');
  await expect(page.getByRole('heading', { name: 'New parcel booking' })).toBeVisible();
  await page.getByLabel('Sender full name').fill(pickup.contactName);
  await page.getByLabel('Recipient full name').fill(destination.contactName);
  await page.getByLabel('Contact number').nth(0).fill(pickup.contactPhone);
  await page.getByLabel('Contact number').nth(1).fill(destination.contactPhone);
  await page.getByLabel('Street address').nth(0).fill(pickup.street);
  await page.getByLabel('Street address').nth(1).fill(destination.street);
  await page.getByLabel('City').nth(0).fill(pickup.city);
  await page.getByLabel('City').nth(1).fill(destination.city);
  await page.getByLabel('District').nth(0).fill(pickup.district);
  await page.getByLabel('District').nth(1).fill(destination.district);
  await page.getByLabel('Parcel contents').fill('Documents');
  await page.getByRole('button', { name: /Get delivery estimate/i }).click();
  if (expectQuote) {
    await expect(page.getByText('Road distance')).toBeVisible();
    await expect(page.getByText('36.5 km')).toBeVisible();
  }
}

test('customer can review a road-distance quote, create and confirm booking', async ({ page }) => {
  await mockCustomer(page);
  await completeBookingForm(page);
  await page.getByRole('button', { name: 'Confirm delivery' }).click();
  await expect(page.getByRole('heading', { name: 'Delivery request confirmed' })).toBeVisible();
  await expect(page.getByText(TRACKING_NUMBER)).toBeVisible();
});

test('customer must approve a price change before booking is confirmed', async ({ page }) => {
  await mockCustomer(page, 600);
  await completeBookingForm(page);
  let confirmations = 0;
  await page.route('**/api/customers/me/deliveries/99/confirm', async route => {
    confirmations++;
    await route.fallback();
  });
  await page.getByRole('button', { name: 'Confirm delivery' }).click();
  await expect(page.getByText(/price changed after your estimate/i)).toBeVisible();
  expect(confirmations).toBe(0);
  await page.getByRole('button', { name: 'Confirm updated price' }).click();
  await expect(page.getByRole('heading', { name: 'Delivery request confirmed' })).toBeVisible();
  expect(confirmations).toBe(1);
});

test('customer can decline a changed fee and cancel the pending booking before editing', async ({ page }) => {
  await mockCustomer(page, 600);
  await page.route('**/api/customers/me/deliveries/99/cancel', route => route.fulfill({
    json: { id: 99, trackingNumber: TRACKING_NUMBER, status: 'CANCELLED' },
  }));
  await completeBookingForm(page);
  await page.getByRole('button', { name: 'Confirm delivery' }).click();
  await expect(page.getByRole('button', { name: 'Decline price & cancel booking' })).toBeVisible();
  await page.getByRole('button', { name: 'Decline price & cancel booking' }).click();
  await expect(page.getByRole('heading', { name: 'New parcel booking' })).toBeVisible();
  await expect(page.getByText(/saved pending booking cancelled/i)).toBeVisible();
  await expect(page.getByLabel('Street address').nth(0)).toHaveValue(pickup.street);
});

test('customer recovers when the confirmation response fails but booking was confirmed', async ({ page }) => {
  await mockCustomer(page);
  await page.route('**/api/customers/me/deliveries/99/confirm', route => route.fulfill({
    status: 503, json: { detail: 'Confirmation response lost' },
  }));
  await page.route('**/api/customers/me/deliveries/99', route => route.fulfill({
    json: { id: 99, trackingNumber: TRACKING_NUMBER, publicTrackingToken: 'public-test',
      deliveryType: 'STANDARD', status: 'CONFIRMED', specialInstructions: null,
      cancellationReason: null, estimatedFee: 439, estimatedDeliveryDate: '2026-11-25',
      createdAt: '2026-11-23T10:00:00Z', deliveredAt: null,
      pickup, destination, parcels, trackingEvents: [] },
  }));
  await completeBookingForm(page);
  await page.getByRole('button', { name: 'Confirm delivery' }).click();
  await expect(page.getByRole('heading', { name: 'Delivery request confirmed' })).toBeVisible();
  await expect(page.getByText(TRACKING_NUMBER)).toBeVisible();
});

test('fallback district quote is clearly identified when Maps distance is unavailable', async ({ page }) => {
  await mockCustomer(page, 650);
  await page.route('**/api/customers/me/deliveries/estimate', route => route.fulfill({
    json: { ...quoted, distanceKm: null, distanceCharge: 0, baseFee: 650,
      totalFee: 650, explanation: 'District fallback tariff applied.' },
  }));
  await page.goto('/customer/deliveries/new');
  await page.getByLabel('Sender full name').fill(pickup.contactName);
  await page.getByLabel('Recipient full name').fill(destination.contactName);
  await page.getByLabel('Contact number').nth(0).fill(pickup.contactPhone);
  await page.getByLabel('Contact number').nth(1).fill(destination.contactPhone);
  await page.getByLabel('Street address').nth(0).fill(pickup.street);
  await page.getByLabel('Street address').nth(1).fill(destination.street);
  await page.getByLabel('City').nth(0).fill(pickup.city);
  await page.getByLabel('City').nth(1).fill(destination.city);
  await page.getByLabel('District').nth(0).fill(pickup.district);
  await page.getByLabel('District').nth(1).fill(destination.district);
  await page.getByLabel('Parcel contents').fill('Documents');
  await page.getByRole('button', { name: /Get delivery estimate/i }).click();
  await expect(page.getByText(/district-based fallback rate/i)).toBeVisible();
  await expect(page.getByText('LKR 650.00').first()).toBeVisible();
});


test('invalid or nonnumeric road distance is never shown or bookable', async ({ page }) => {
  await mockCustomer(page);
  await page.route('**/api/customers/me/deliveries/estimate', route => route.fulfill({
    json: { ...quoted, distanceKm: 'NaN' },
  }));
  await completeBookingForm(page, false);
  await expect(page.getByText(/invalid delivery estimate/i)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'New parcel booking' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirm delivery' })).toHaveCount(0);
});

test('pending delivery detail recovers after a lost confirmation response', async ({ page }) => {
  await mockCustomer(page);
  const booking = { id: 99, trackingNumber: TRACKING_NUMBER, publicTrackingToken: 'public-test',
    deliveryType: 'STANDARD', status: 'PENDING', specialInstructions: null,
    cancellationReason: null, estimatedFee: 439, estimatedDeliveryDate: '2026-11-25',
    createdAt: '2026-11-23T10:00:00Z', deliveredAt: null,
    pickup, destination, parcels, trackingEvents: [] };
  let confirmed = false;
  await page.route('**/api/customers/me/deliveries/99', route => route.fulfill({
    json: { ...booking, status: confirmed ? 'CONFIRMED' : 'PENDING' },
  }));
  await page.route('**/api/customers/me/deliveries/99/confirm', route => {
    confirmed = true;
    return route.fulfill({ status: 503, json: { detail: 'Confirmation response lost' } });
  });
  await page.goto('/customer/deliveries/99');
  await expect(page.getByRole('button', { name: 'Confirm delivery' })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm delivery' }).click();
  await expect(page.getByText('Delivery confirmed.')).toBeVisible();
  await expect(page.getByText('Created', { exact: true }).first()).toBeVisible();
});
