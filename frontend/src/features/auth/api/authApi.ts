import { env } from '../../../config/env';
import { createChallenge, takeVerifier } from '../lib/pkce';
import { clearTokens, getAccessToken, getRefreshToken, saveTokens, type Tokens } from '../lib/session';

/** Errors from the auth service come as RFC 9457 Problem Details: show their "detail", never raw internals. */
export class AuthError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`${env.authUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new AuthError(response.status, problem?.detail ?? 'Something went wrong. Please try again.', problem?.code);
  }
  return (response.status === 204 || response.status === 202 ? undefined : await response.json()) as T;
}

/** Always answers the same way whether or not the email is new (the service hides which emails exist). */
export function signUp(name: string, email: string, password: string): Promise<void> {
  return post<void>('/api/v1/auth/signup', { name, email, password });
}

export async function logIn(email: string, password: string): Promise<void> {
  saveTokens(await post<Tokens>('/api/v1/auth/login', { email, password }));
}

export function verifyEmail(token: string): Promise<void> {
  return post<void>('/api/v1/auth/email-verification', { token });
}

/** Forgot password: always 202 with the same answer, whether or not the email has an account. */
export function requestPasswordReset(email: string): Promise<void> {
  return post<void>('/api/v1/auth/password-reset', { email });
}

/** Sets the new password with the one-time token from the email link (#token=...). Ends every session. */
export function confirmPasswordReset(token: string, newPassword: string): Promise<void> {
  return post<void>('/api/v1/auth/password-reset/confirm', { token, new_password: newPassword });
}

/** Leaves the page: Google, then the auth service, then back to /auth/callback#code=... */
export async function startGoogleLogin(): Promise<void> {
  const challenge = await createChallenge();
  const params = new URLSearchParams({ code_challenge: challenge, frontend: env.frontendId });
  window.location.assign(`${env.authUrl}/oauth2/authorization/google?${params}`);
}

export async function finishGoogleLogin(code: string): Promise<void> {
  const verifier = takeVerifier();
  if (!verifier) {
    throw new AuthError(400, 'This login was started in another tab or has expired. Please try again.');
  }
  saveTokens(await post<Tokens>('/api/v1/auth/google/exchange', { code, verifier }));
}

let pendingRefresh: Promise<boolean> | null = null;

/** Swaps the refresh token for a new pair (the old refresh token stops working: rotation). */
export function refresh(): Promise<boolean> {
  if (pendingRefresh) {
    return pendingRefresh;
  }
  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    return Promise.resolve(false);
  }
  pendingRefresh = post<Tokens>('/api/v1/auth/refresh', { refresh_token: refreshToken })
    .then((tokens) => {
      saveTokens(tokens);
      return true;
    })
    .catch(() => {
      clearTokens();
      return false;
    })
    .finally(() => {
      pendingRefresh = null;
    });
  return pendingRefresh;
}

export async function logOut(): Promise<void> {
  const refreshToken = getRefreshToken();
  clearTokens();
  if (refreshToken) {
    await post<void>('/api/v1/auth/logout', { refresh_token: refreshToken }).catch(() => undefined);
  }
}

/**
 * The signed-in person's name from the auth service's OpenID userinfo endpoint. Used when the access token has no
 * "name" claim (e.g. right after sign-up). Null if it can't be read: callers show a generic label instead.
 */
export async function fetchAccountName(): Promise<string | null> {
  try {
    const response = await authorizedFetch(`${env.authUrl}/oauth2/userinfo`);
    if (!response.ok) {
      return null;
    }
    const info = (await response.json()) as { name?: string; given_name?: string; family_name?: string };
    const name = info.name?.trim() || [info.given_name, info.family_name].filter(Boolean).join(' ').trim();
    return name || null;
  } catch {
    return null;
  }
}

/** Calls a SwiftDrop API with the access token; on 401 it refreshes once and retries. */
export async function authorizedFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!getAccessToken()) {
    await refresh();
  }
  const send = () =>
    fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${getAccessToken() ?? ''}` } });
  const tokenUsed = getAccessToken();
  let response = await send();
  if (response.status === 401) {
    const alreadyRefreshed = Boolean(getAccessToken() && getAccessToken() !== tokenUsed);
    if (alreadyRefreshed || (await refresh())) {
      response = await send();
    }
  }
  return response;
}
