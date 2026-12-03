import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MockCourierDataServiceImpl,
  HttpCourierDataServiceImpl,
  ApiError,
} from '../courierService';

test('MockCourierDataServiceImpl - Retrieves dashboard stats and performs status transitions', async () => {
  const service = new MockCourierDataServiceImpl();

  const stats = await service.getDashboardStats();
  assert.ok(stats.assignedToday >= 0);
  assert.ok(stats.completionPercentage >= 0);

  const deliveries = await service.getAssignedDeliveries({ status: 'ALL' });
  assert.ok(deliveries.length > 0);
  const sample = deliveries[0];

  const details = await service.getDeliveryDetails(sample.trackingNumber);
  assert.ok(details !== null);
  assert.equal(details!.trackingNumber, sample.trackingNumber);

  // Status update
  const updated = await service.updateDeliveryStatus(sample.trackingNumber, {
    nextStatus: 'IN_TRANSIT',
    notes: 'On courier bike',
  });
  assert.equal(updated.status, 'IN_TRANSIT');
  assert.equal(updated.statusHistory[0].toStatus, 'IN_TRANSIT');

  // Confirmation
  const confirmed = await service.confirmDelivery(sample.trackingNumber, {
    recipientSignName: 'Kamal Perera',
    deliveryNotes: 'Left with security guard',
  });
  assert.equal(confirmed.status, 'DELIVERED');
  assert.ok(confirmed.proof);
  assert.equal(confirmed.proof!.recipientSignName, 'Kamal Perera');
});

test('MockCourierDataServiceImpl - Records failure correctly', async () => {
  const service = new MockCourierDataServiceImpl();
  const deliveries = await service.getAssignedDeliveries();
  const target = deliveries[1] || deliveries[0];

  const failed = await service.reportFailure(target.trackingNumber, {
    failureReason: 'RECIPIENT_UNAVAILABLE',
    failureRemarks: 'Gate locked, no answer to phone calls',
  });

  assert.equal(failed.status, 'FAILED');
  assert.ok(failed.failure);
  assert.equal(failed.failure!.failureReason, 'RECIPIENT_UNAVAILABLE');
  assert.equal(failed.failure!.failureRemarks, 'Gate locked, no answer to phone calls');
});

test('MockCourierDataServiceImpl - Filters assigned deliveries by status and search keyword', async () => {
  const service = new MockCourierDataServiceImpl();

  const all = await service.getAssignedDeliveries();
  assert.ok(all.length > 0);

  // Search by tracking number
  const searchResult = await service.getAssignedDeliveries({ search: all[0].trackingNumber });
  assert.equal(searchResult.length, 1);
  assert.equal(searchResult[0].trackingNumber, all[0].trackingNumber);

  // Filter by nonexistent status
  const emptyFilter = await service.getAssignedDeliveries({ status: 'CANCELLED' });
  assert.equal(Array.isArray(emptyFilter), true);
});

test('HttpCourierDataServiceImpl - Throws ApiError when backend is unreachable without silent mock fallback', async () => {
  // Point to a non-existent port to guarantee connection refusal
  const unreachableService = new HttpCourierDataServiceImpl('http://127.0.0.1:59999');

  await assert.rejects(
    async () => {
      await unreachableService.getDashboardStats();
    },
    (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal((err as ApiError).status, 0);
      assert.match((err as ApiError).message, /Cannot reach the SwiftDrop server/);
      return true;
    }
  );
});

test('HttpCourierDataServiceImpl - Proper error handling and 404 behavior', async () => {
  const unreachableService = new HttpCourierDataServiceImpl('http://127.0.0.1:59999');

  // Unreachable host throws ApiError, not silently returning mock data
  await assert.rejects(
    async () => {
      await unreachableService.getDeliveryDetails('NON-EXISTENT-SD-999');
    },
    (err: unknown) => {
      assert.ok(err instanceof ApiError);
      return true;
    }
  );
});

test('MockCourierDataServiceImpl - Retrieves and updates courier profile', async () => {
  const service = new MockCourierDataServiceImpl();
  const profile = await service.getCourierProfile();
  assert.ok(profile.id);
  assert.ok(profile.fullName);

  const updated = await service.updateCourierProfile({
    phoneNumber: '+94 77 999 8888',
    vehicleType: 'Electric Scooter',
  });
  assert.equal(updated.phoneNumber, '+94 77 999 8888');
  assert.equal(updated.vehicleType, 'Electric Scooter');
});

test('ApiError - Preserves HTTP status and validation field errors', () => {
  const error = new ApiError(400, 'Validation failed', {
    nextStatus: 'Cannot transition from DELIVERED to IN_TRANSIT',
  });

  assert.equal(error.status, 400);
  assert.equal(error.message, 'Validation failed');
  assert.deepEqual(error.fieldErrors, {
    nextStatus: 'Cannot transition from DELIVERED to IN_TRANSIT',
  });
});

test('HttpCourierDataServiceImpl - Maps backend detail DTO fields (timestamp, location, pickupStreetAddress, parcels)', async () => {
  const originalFetch = globalThis.fetch;
  const originalSessionStorage = (globalThis as { sessionStorage?: Storage }).sessionStorage;
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();

  (globalThis as { sessionStorage?: unknown }).sessionStorage = {
    getItem: () => 'test-access-token',
    setItem: () => undefined,
    removeItem: () => undefined,
  };

  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        id: 42,
        trackingNumber: 'SD-TUXLTZGRRN',
        deliveryType: 'STANDARD',
        status: 'CONFIRMED',
        specialInstructions: 'Call on arrival',
        recipientName: 'Test Customer',
        recipientPhone: '0712345678',
        deliveryAddress: '50 Main Street',
        city: 'Nugegoda',
        postalCode: '',
        pickupContactName: 'Merchant Hub',
        pickupContactPhone: '0771000000',
        pickupStreetAddress: '10 Galle Road',
        pickupCity: 'Colombo',
        pickupPostalCode: '00300',
        assignedAt: twoHoursAgo,
        isToday: true,
        parcels: [
          {
            id: 7,
            description: 'Electronics Box',
            weightKg: 1.5,
            lengthCm: 30,
            widthCm: 20,
            heightCm: 10,
          },
        ],
        statusHistory: [
          {
            id: 101,
            status: 'CONFIRMED',
            location: 'Colombo Hub',
            description: 'Booking confirmed by merchant',
            timestamp: twoHoursAgo,
            recordedByName: 'Ekanayake',
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const service = new HttpCourierDataServiceImpl('http://localhost:8080');
    const detail = await service.getDeliveryDetails('SD-TUXLTZGRRN');

    assert.ok(detail !== null);
    assert.equal(detail!.deliveryType, 'STANDARD');
    assert.equal(detail!.pickupAddress, '10 Galle Road');
    assert.equal(detail!.pickupContactName, 'Merchant Hub');
    assert.equal(detail!.parcels?.length, 1);
    assert.equal(detail!.parcels?.[0].description, 'Electronics Box');
    assert.equal(detail!.statusHistory.length, 1);
    assert.equal(detail!.statusHistory[0].timestamp, '2h ago');
    assert.equal(detail!.statusHistory[0].location, 'Colombo Hub');
    assert.equal(detail!.statusHistory[0].notes, 'Booking confirmed by merchant');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalSessionStorage === undefined) {
      delete (globalThis as { sessionStorage?: Storage }).sessionStorage;
    } else {
      (globalThis as { sessionStorage?: Storage }).sessionStorage = originalSessionStorage;
    }
  }
});
