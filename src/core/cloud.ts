// Lightweight Zero-Bloat Supabase Live Sync Client (REST + Auto-Sync Polling)
// Works automatically when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are configured.
// Falls back cleanly to zero-server URL-hash sharing when unconfigured or offline.

import type { GroupTab } from '../config.ts';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '') || '';
const SUPABASE_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '';

export function isCloudSyncEnabled(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

function headers(): Record<string, string> {
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates,return=minimal',
  };
}

export function generateLiveRoomId(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const arr = new Uint8Array(8);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => chars[b % chars.length]).join('');
}

export async function pushLiveTrip(roomId: string, group: GroupTab): Promise<boolean> {
  if (!isCloudSyncEnabled()) return false;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/settl_trips`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        id: roomId,
        payload: group,
        updated_at: new Date().toISOString(),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchLiveTrip(roomId: string): Promise<{ group: GroupTab; updatedAt: string } | null> {
  if (!isCloudSyncEnabled()) return null;
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/settl_trips?id=eq.${encodeURIComponent(roomId)}&select=payload,updated_at`,
      { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ payload: GroupTab; updated_at: string }>;
    if (!rows[0]?.payload) return null;
    return { group: rows[0].payload, updatedAt: rows[0].updated_at };
  } catch {
    return null;
  }
}

export function buildLiveTripUrl(roomId: string): string {
  if (typeof window === 'undefined') return '';
  return `${window.location.origin}${window.location.pathname}?live=${encodeURIComponent(roomId)}`;
}
