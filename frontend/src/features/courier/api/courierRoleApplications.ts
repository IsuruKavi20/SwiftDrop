import { env } from '../../../config/env';
import { authorizedFetch } from '../../auth/api/authApi';

export type CourierApplicationStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';

export interface CourierApplicationDetails {
  phoneNumber: string;
  vehicleType: string;
  vehicleNumber: string;
  preferredZone?: string;
  additionalNote?: string;
}

export interface CourierRoleApplication {
  id: string;
  role: 'COURIER' | 'DISPATCHER' | string;
  status: CourierApplicationStatus;
  note: string | null;
  parsedDetails: CourierApplicationDetails;
  rejectionReason: string | null;
  createdAt: string | null;
  decidedAt: string | null;
}

export class CourierApplicationApiError extends Error {
  readonly status: number;
  readonly fieldErrors: Record<string, string>;

  constructor(status: number, message: string, fieldErrors: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

export const COURIER_NOTE_MAX_LENGTH = 500;
export const COURIER_VEHICLE_TYPES = [
  'Motorcycle',
  'Bike',
  'Three-Wheeler',
  'Car',
  'Van',
  'Lorry',
] as const;

const KNOWN_STATUSES: readonly CourierApplicationStatus[] = ['PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN'];

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function firstText(raw: JsonObject, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number') return String(value);
  }
  return null;
}

function listFromBody(body: unknown): unknown[] {
  if (Array.isArray(body)) return body;
  if (!isObject(body)) return [];
  for (const key of ['applications', 'items', 'content', 'results', 'data']) {
    if (Array.isArray(body[key])) return body[key] as unknown[];
  }
  return [];
}

function sanitizeSegment(value: string): string {
  return value.replace(/[|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Formats courier onboarding credentials into a human-readable, machine-parseable string that fits
 * inside the Auth Service's 500-character `note` field (requiring zero database migrations).
 */
export function formatCourierApplicationNote(details: CourierApplicationDetails): string {
  const parts: string[] = [];
  const phone = sanitizeSegment(details.phoneNumber);
  const vehicle = sanitizeSegment(details.vehicleType);
  const plate = sanitizeSegment(details.vehicleNumber);
  const zone = details.preferredZone ? sanitizeSegment(details.preferredZone) : '';
  const extra = details.additionalNote ? sanitizeSegment(details.additionalNote) : '';

  if (phone) parts.push(`Phone: ${phone}`);
  if (vehicle) parts.push(`Vehicle: ${vehicle}`);
  if (plate) parts.push(`Plate: ${plate}`);
  if (zone) parts.push(`Zone: ${zone}`);

  const base = parts.join(' | ');
  if (!extra) {
    return base.slice(0, COURIER_NOTE_MAX_LENGTH);
  }

  const prefix = base ? `${base} | Note: ` : 'Note: ';
  const remaining = COURIER_NOTE_MAX_LENGTH - prefix.length;
  if (remaining <= 0) {
    return base.slice(0, COURIER_NOTE_MAX_LENGTH);
  }
  return `${prefix}${extra.slice(0, remaining)}`;
}

/** Parses structured courier details from an Auth Service role application `note`, falling back safely on free text. */
export function parseCourierApplicationNote(note?: string | null): CourierApplicationDetails {
  const empty: CourierApplicationDetails = {
    phoneNumber: '',
    vehicleType: '',
    vehicleNumber: '',
    preferredZone: '',
    additionalNote: '',
  };
  if (!note || !note.trim()) return empty;

  const segments = note.split('|').map((segment) => segment.trim()).filter(Boolean);
  let matchedStructured = false;
  const parsed: CourierApplicationDetails = { ...empty };
  const extras: string[] = [];

  for (const segment of segments) {
    const colonIdx = segment.indexOf(':');
    if (colonIdx <= 0) {
      extras.push(segment);
      continue;
    }
    const key = segment.slice(0, colonIdx).trim().toLowerCase();
    const val = segment.slice(colonIdx + 1).trim();
    if (key === 'phone' || key === 'phone number') {
      parsed.phoneNumber = val;
      matchedStructured = true;
    } else if (key === 'vehicle' || key === 'vehicle type') {
      parsed.vehicleType = val;
      matchedStructured = true;
    } else if (key === 'plate' || key === 'vehicle number' || key === 'vehicle no') {
      parsed.vehicleNumber = val;
      matchedStructured = true;
    } else if (key === 'zone' || key === 'area' || key === 'preferred zone') {
      parsed.preferredZone = val;
      matchedStructured = true;
    } else if (key === 'note' || key === 'notes') {
      if (val) extras.push(val);
      matchedStructured = true;
    } else {
      extras.push(segment);
    }
  }

  if (!matchedStructured) {
    return { ...empty, additionalNote: note.trim() };
  }

  parsed.additionalNote = extras.join(' · ');
  return parsed;
}

function normalizeApplication(raw: unknown): CourierRoleApplication | null {
  if (!isObject(raw)) return null;
  const id = firstText(raw, 'id', 'applicationId', 'application_id');
  if (!id) return null;

  const role = (firstText(raw, 'role', 'requestedRole', 'requested_role') ?? 'COURIER')
    .toUpperCase()
    .replace(/^ROLE_/, '');
  const rawStatus = (firstText(raw, 'status', 'state') ?? 'PENDING').toUpperCase();
  const status: CourierApplicationStatus = (KNOWN_STATUSES as readonly string[]).includes(rawStatus)
    ? (rawStatus as CourierApplicationStatus)
    : 'PENDING';
  const note = firstText(raw, 'note', 'applicationNote', 'application_note');
  const rejectionReason = firstText(raw, 'rejectionReason', 'rejection_reason', 'decisionReason', 'decision_reason', 'reason');
  const createdAt = firstText(raw, 'createdAt', 'created_at', 'submittedAt', 'submitted_at', 'appliedAt', 'applied_at');
  const decidedAt = firstText(raw, 'decidedAt', 'decided_at', 'reviewedAt', 'reviewed_at');

  return {
    id,
    role,
    status,
    note,
    parsedDetails: parseCourierApplicationNote(note),
    rejectionReason,
    createdAt,
    decidedAt,
  };
}

async function authRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await authorizedFetch(`${env.authUrl}${path}`, {
      ...init,
      headers: init.body ? { 'Content-Type': 'application/json', ...init.headers } : init.headers,
    });
  } catch {
    throw new CourierApplicationApiError(
      0,
      `Cannot reach the SwiftDrop auth service at ${env.authUrl}. Check your connection and try again.`,
    );
  }

  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    const fieldErrors: Record<string, string> = {};
    if (problem && isObject(problem.errors)) {
      for (const [key, val] of Object.entries(problem.errors)) {
        if (typeof val === 'string') {
          fieldErrors[key] = val;
        }
      }
    }

    const detail =
      Object.values(fieldErrors)[0] ??
      (typeof problem?.detail === 'string' && problem.detail.trim() ? problem.detail.trim() : null) ??
      (typeof problem?.title === 'string' && problem.title.trim() ? problem.title.trim() : null) ??
      (typeof problem?.message === 'string' && problem.message.trim() ? problem.message.trim() : null) ??
      (response.status === 409
        ? 'You already have an active courier application or cannot apply for this role right now.'
        : response.status === 400
          ? 'Some application details are invalid. Please check your entries.'
          : response.status === 401
            ? 'Your session has ended. Please log in again.'
            : 'Something went wrong with your courier application. Please try again.');

    throw new CourierApplicationApiError(response.status, detail, fieldErrors);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Lists the signed-in user's COURIER role applications, newest first. */
export async function getMyCourierApplications(): Promise<CourierRoleApplication[]> {
  const body = await authRequest<unknown>('/api/v1/me/role-applications');
  const items = listFromBody(body)
    .map(normalizeApplication)
    .filter((item): item is CourierRoleApplication => item !== null && item.role === 'COURIER');

  return items.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

/**
 * Picks the most relevant courier application to show the applicant:
 * APPROVED first, then PENDING, then the newest REJECTED (ignoring WITHDRAWN so the user can re-apply).
 */
export function selectActiveCourierApplication(
  applications: readonly CourierRoleApplication[],
): CourierRoleApplication | null {
  const approved = applications.find((app) => app.status === 'APPROVED');
  if (approved) return approved;
  const pending = applications.find((app) => app.status === 'PENDING');
  if (pending) return pending;
  const rejected = applications.find((app) => app.status === 'REJECTED');
  return rejected ?? null;
}

/** Submits a new COURIER role application to the Auth Service (`POST /api/v1/me/role-applications`). */
export async function submitCourierApplication(
  details: CourierApplicationDetails,
): Promise<CourierRoleApplication> {
  const note = formatCourierApplicationNote(details);
  const body = await authRequest<unknown>('/api/v1/me/role-applications', {
    method: 'POST',
    body: JSON.stringify({
      role: 'COURIER',
      note: note || undefined,
    }),
  });

  const normalized = normalizeApplication(body);
  if (normalized) return normalized;

  return {
    id: 'pending',
    role: 'COURIER',
    status: 'PENDING',
    note,
    parsedDetails: details,
    rejectionReason: null,
    createdAt: new Date().toISOString(),
    decidedAt: null,
  };
}

/** Withdraws a pending COURIER role application (`DELETE /api/v1/me/role-applications/{id}`). */
export async function withdrawCourierApplication(applicationId: string): Promise<void> {
  await authRequest<void>(`/api/v1/me/role-applications/${encodeURIComponent(applicationId)}`, {
    method: 'DELETE',
  });
}
