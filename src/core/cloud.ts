// Zero-Bloat Supabase Live Sync + Optional Google Sign-In (PKCE OAuth)
// - Zero-login users get hardened 30-day live rooms with separate View-Only & Co-Edit links.
// - Optional Google Sign-In syncs profile (UPI ID) & permanent trips across all devices.

import type { GroupTab } from '../config.ts';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '') || '';
const SUPABASE_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '';

const AUTH_STORAGE_KEY = 'settl.sb.session.v1';
const PKCE_VERIFIER_KEY = 'settl.sb.pkce.v1';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatar?: string;
}

interface StoredSession {
  access_token: string;
  refresh_token: string;
  expires_at: number; // unix seconds
  user: AuthUser;
}

export function isCloudSyncEnabled(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

function loadSession(): StoredSession | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    return parsed?.access_token && parsed?.user?.id ? parsed : null;
  } catch {
    return null;
  }
}

function saveSession(session: StoredSession | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!session) localStorage.removeItem(AUTH_STORAGE_KEY);
    else localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}

function extractAuthUser(rawUser: Record<string, unknown>): AuthUser {
  const meta = (rawUser.user_metadata as Record<string, unknown> | undefined) || {};
  return {
    id: String(rawUser.id || ''),
    email: String(rawUser.email || ''),
    name: String(meta.full_name || meta.name || String(rawUser.email || '').split('@')[0] || 'User'),
    avatar: typeof meta.avatar_url === 'string' ? meta.avatar_url : typeof meta.picture === 'string' ? meta.picture : undefined,
  };
}

export function getAuthUser(): AuthUser | null {
  return loadSession()?.user || null;
}

async function getValidAccessToken(): Promise<string | null> {
  const session = loadSession();
  if (!session || !isCloudSyncEnabled()) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (session.expires_at > nowSec + 60) return session.access_token;
  if (!session.refresh_token) return null;

  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    });
    if (!res.ok) {
      saveSession(null);
      return null;
    }
    const data = (await res.json()) as {
      access_token: string;
      refresh_token: string;
      expires_in?: number;
      user?: Record<string, unknown>;
    };
    const next: StoredSession = {
      access_token: data.access_token,
      refresh_token: data.refresh_token || session.refresh_token,
      expires_at: nowSec + Number(data.expires_in || 3600),
      user: data.user ? extractAuthUser(data.user) : session.user,
    };
    saveSession(next);
    return next.access_token;
  } catch {
    return session.access_token;
  }
}

async function buildHeaders(): Promise<Record<string, string>> {
  const h: Record<string, string> = {
    apikey: SUPABASE_KEY,
    'Content-Type': 'application/json',
  };
  const userToken = await getValidAccessToken();
  if (userToken) {
    h.Authorization = `Bearer ${userToken}`;
  } else if (SUPABASE_KEY.startsWith('eyJ')) {
    h.Authorization = `Bearer ${SUPABASE_KEY}`;
  }
  return h;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function startGoogleSignIn(): Promise<void> {
  if (!isCloudSyncEnabled() || typeof window === 'undefined') return;
  const verifierBytes = new Uint8Array(32);
  crypto.getRandomValues(verifierBytes);
  const verifier = base64UrlEncode(verifierBytes);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = base64UrlEncode(new Uint8Array(digest));

  try {
    sessionStorage.setItem(PKCE_VERIFIER_KEY, verifier);
  } catch {
    // ignore
  }

  const redirectTo = `${window.location.origin}${window.location.pathname}`;
  const url =
    `${SUPABASE_URL}/auth/v1/authorize?provider=google` +
    `&redirect_to=${encodeURIComponent(redirectTo)}` +
    `&code_challenge=${encodeURIComponent(challenge)}` +
    `&code_challenge_method=S256`;
  window.location.href = url;
}

export async function handleAuthCallback(): Promise<AuthUser | null> {
  if (!isCloudSyncEnabled() || typeof window === 'undefined') return getAuthUser();
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');

  if (code) {
    const verifier = sessionStorage.getItem(PKCE_VERIFIER_KEY) || '';
    sessionStorage.removeItem(PKCE_VERIFIER_KEY);
    if (verifier) {
      try {
        const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=pkce`, {
          method: 'POST',
          headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ auth_code: code, code_verifier: verifier }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            access_token: string;
            refresh_token: string;
            expires_in?: number;
            user: Record<string, unknown>;
          };
          const session: StoredSession = {
            access_token: data.access_token,
            refresh_token: data.refresh_token,
            expires_at: Math.floor(Date.now() / 1000) + Number(data.expires_in || 3600),
            user: extractAuthUser(data.user),
          };
          saveSession(session);
        }
      } catch {
        // ignore
      }
    }
    params.delete('code');
    const qs = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
  }

  return getAuthUser();
}

export async function signOutGoogle(): Promise<void> {
  const token = await getValidAccessToken();
  saveSession(null);
  if (token && isCloudSyncEnabled()) {
    try {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${token}` },
      });
    } catch {
      // ignore
    }
  }
}

export async function fetchCloudProfile(): Promise<{ displayName: string; upiId: string; phone: string } | null> {
  const user = getAuthUser();
  if (!user || !isCloudSyncEnabled()) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/user_profiles?id=eq.${encodeURIComponent(user.id)}&select=display_name,upi_id,phone`, {
      headers: await buildHeaders(),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ display_name: string; upi_id: string; phone: string }>;
    if (!rows[0]) return null;
    return {
      displayName: rows[0].display_name || '',
      upiId: rows[0].upi_id || '',
      phone: rows[0].phone || '',
    };
  } catch {
    return null;
  }
}

export async function saveCloudProfile(displayName: string, upiId: string, phone: string): Promise<boolean> {
  const user = getAuthUser();
  if (!user || !isCloudSyncEnabled()) return false;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/user_profiles`, {
      method: 'POST',
      headers: {
        ...(await buildHeaders()),
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({
        id: user.id,
        display_name: displayName,
        upi_id: upiId,
        phone,
        updated_at: new Date().toISOString(),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function randomToken(len: number): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => chars[b % chars.length]).join('');
}

export function generateLiveRoomId(): string {
  return randomToken(12);
}

export function generateEditKey(): string {
  return randomToken(12);
}

function sanitizeGroupForCloud(group: GroupTab): Omit<GroupTab, 'cloudEditKey' | 'readOnly'> {
  const { cloudEditKey: _k, readOnly: _r, ...clean } = group;
  return clean;
}

export async function pushLiveTrip(roomId: string, group: GroupTab, editKey?: string): Promise<boolean> {
  if (!isCloudSyncEnabled()) return false;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/upsert_settl_trip`, {
      method: 'POST',
      headers: await buildHeaders(),
      body: JSON.stringify({
        p_id: roomId,
        p_payload: sanitizeGroupForCloud(group),
        p_edit_key: editKey || group.cloudEditKey || null,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchLiveTrip(roomId: string): Promise<{ group: GroupTab; updatedAt: string; expiresAt: string | null } | null> {
  if (!isCloudSyncEnabled()) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_settl_trip`, {
      method: 'POST',
      headers: await buildHeaders(),
      body: JSON.stringify({ p_id: roomId }),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ payload: GroupTab; updated_at: string; expires_at: string | null }>;
    if (!rows[0]?.payload) return null;
    return { group: rows[0].payload, updatedAt: rows[0].updated_at, expiresAt: rows[0].expires_at };
  } catch {
    return null;
  }
}

export async function listMyCloudTrips(): Promise<GroupTab[]> {
  if (!getAuthUser() || !isCloudSyncEnabled()) return [];
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/list_my_settl_trips`, {
      method: 'POST',
      headers: await buildHeaders(),
      body: '{}',
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{ id: string; payload: GroupTab }>;
    return rows.filter((r) => r.payload).map((r) => ({ ...r.payload, cloudId: r.id, readOnly: false }));
  } catch {
    return [];
  }
}

export async function deleteMyCloudTrip(roomId: string): Promise<boolean> {
  if (!getAuthUser() || !isCloudSyncEnabled()) return false;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/delete_my_settl_trip`, {
      method: 'POST',
      headers: await buildHeaders(),
      body: JSON.stringify({ p_id: roomId }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function buildLiveTripUrl(roomId: string, editKey?: string): string {
  if (typeof window === 'undefined') return '';
  const base = `${window.location.origin}${window.location.pathname}?live=${encodeURIComponent(roomId)}`;
  return editKey ? `${base}&key=${encodeURIComponent(editKey)}` : base;
}
