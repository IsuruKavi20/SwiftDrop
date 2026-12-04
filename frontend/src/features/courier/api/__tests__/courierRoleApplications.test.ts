import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

class MemoryStorage {
  private items = new Map<string, string>();
  getItem(key: string) { return this.items.get(key) ?? null; }
  setItem(key: string, value: string) { this.items.set(key, String(value)); }
  removeItem(key: string) { this.items.delete(key); }
  clear() { this.items.clear(); }
}

const g = globalThis as Record<string, unknown>;
g.localStorage = new MemoryStorage();
g.sessionStorage = new MemoryStorage();

const { saveTokens, clearTokens } = await import('../../../auth/lib/session');
const {
  COURIER_NOTE_MAX_LENGTH,
  formatCourierApplicationNote,
  parseCourierApplicationNote,
  getMyCourierApplications,
  selectActiveCourierApplication,
  submitCourierApplication,
  withdrawCourierApplication,
} = await import('../courierRoleApplications');

function fakeAccessToken(): string {
  const part = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
  return `${part({ alg: 'none' })}.${part({
    sub: 'user-courier-applicant',
    roles: ['CUSTOMER'],
    entitlements: ['parcel:read-own'],
    exp: Math.floor(Date.now() / 1000) + 900,
  })}.sig`;
}

beforeEach(() => {
  (g.localStorage as MemoryStorage).clear();
  (g.sessionStorage as MemoryStorage).clear();
  clearTokens();
  saveTokens({ access_token: fakeAccessToken(), refresh_token: 'ref-1', expires_in: 900 });
});

test('formatCourierApplicationNote and parseCourierApplicationNote round-trip cleanly within 500 chars', () => {
  const formatted = formatCourierApplicationNote({
    phoneNumber: '0771234567',
    vehicleType: 'Motorcycle',
    vehicleNumber: 'WP ABC-1234',
    preferredZone: 'Colombo',
    additionalNote: 'Valid riding license | 3 years experience',
  });

  assert.ok(formatted.length <= COURIER_NOTE_MAX_LENGTH);
  const parsed = parseCourierApplicationNote(formatted);
  assert.equal(parsed.phoneNumber, '0771234567');
  assert.equal(parsed.vehicleType, 'Motorcycle');
  assert.equal(parsed.vehicleNumber, 'WP ABC-1234');
  assert.equal(parsed.preferredZone, 'Colombo');
  assert.equal(parsed.additionalNote, 'Valid riding license 3 years experience');
});

test('formatCourierApplicationNote enforces 500-char Auth Service limit on long notes', () => {
  const longNote = 'x'.repeat(600);
  const formatted = formatCourierApplicationNote({
    phoneNumber: '+94771234567',
    vehicleType: 'Van',
    vehicleNumber: 'WP XYZ-9988',
    preferredZone: 'Western Metro',
    additionalNote: longNote,
  });

  assert.equal(formatted.length, COURIER_NOTE_MAX_LENGTH);
  const parsed = parseCourierApplicationNote(formatted);
  assert.equal(parsed.phoneNumber, '+94771234567');
  assert.equal(parsed.vehicleType, 'Van');
  assert.equal(parsed.vehicleNumber, 'WP XYZ-9988');
});

test('parseCourierApplicationNote falls back gracefully for plain free-text notes', () => {
  const parsed = parseCourierApplicationNote('I have a motorbike and a valid licence');
  assert.equal(parsed.phoneNumber, '');
  assert.equal(parsed.vehicleType, '');
  assert.equal(parsed.additionalNote, 'I have a motorbike and a valid licence');
});

test('submitCourierApplication posts role=COURIER and parses response', async () => {
  let capturedUrl = '';
  let capturedBody = '';
  g.fetch = async (input: unknown, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedBody = String(init?.body ?? '');
    return new Response(
      JSON.stringify({
        id: 'app-42',
        role: 'COURIER',
        status: 'PENDING',
        note: JSON.parse(capturedBody).note,
        createdAt: '2026-12-04T12:00:00Z',
      }),
      { status: 201, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const created = await submitCourierApplication({
    phoneNumber: '0779876543',
    vehicleType: 'Car',
    vehicleNumber: 'CP CAB-5555',
    preferredZone: 'Kandy',
  });

  assert.ok(capturedUrl.endsWith('/api/v1/me/role-applications'));
  const sent = JSON.parse(capturedBody) as { role: string; note: string };
  assert.equal(sent.role, 'COURIER');
  assert.match(sent.note, /Phone: 0779876543/);
  assert.equal(created.id, 'app-42');
  assert.equal(created.status, 'PENDING');
  assert.equal(created.parsedDetails.vehicleType, 'Car');
  assert.equal(created.parsedDetails.vehicleNumber, 'CP CAB-5555');
});

test('getMyCourierApplications filters COURIER apps and selectActiveCourierApplication prioritizes APPROVED > PENDING > REJECTED', async () => {
  g.fetch = async () =>
    new Response(
      JSON.stringify([
        { id: '1', role: 'DISPATCHER', status: 'PENDING', createdAt: '2026-12-04T11:00:00Z' },
        { id: '2', role: 'COURIER', status: 'WITHDRAWN', createdAt: '2026-12-02T10:00:00Z' },
        { id: '3', role: 'COURIER', status: 'REJECTED', reason: 'Missing plate', createdAt: '2026-12-03T10:00:00Z' },
        { id: '4', role: 'COURIER', status: 'PENDING', note: 'Phone: 0771112222 | Vehicle: Bike', createdAt: '2026-12-04T10:00:00Z' },
      ]),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );

  const apps = await getMyCourierApplications();
  assert.equal(apps.length, 3);
  const active = selectActiveCourierApplication(apps);
  assert.equal(active?.id, '4');
  assert.equal(active?.status, 'PENDING');
  assert.equal(active?.parsedDetails.phoneNumber, '0771112222');
});

test('withdrawCourierApplication calls DELETE /api/v1/me/role-applications/{id}', async () => {
  let method = '';
  let url = '';
  g.fetch = async (input: unknown, init?: RequestInit) => {
    url = String(input);
    method = init?.method ?? 'GET';
    return new Response(null, { status: 204 });
  };

  await withdrawCourierApplication('app-99');
  assert.equal(method, 'DELETE');
  assert.ok(url.endsWith('/api/v1/me/role-applications/app-99'));
});
