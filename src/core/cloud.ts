// Lightweight Zero-Bloat Supabase Live Sync Client (Hardened RPC + Auto-Sync Polling)
// Works automatically when VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are configured.
// Falls back cleanly to zero-server URL-hash sharing when unconfigured or offline.

import type { GroupTab } from '../config.ts';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.replace(/\/$/, '') || '';
const SUPABASE_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || '';

export function isCloudSyncEnabled(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_KEY);
}

function headers(): Record<string, string> {
  const h: Record<string, string> = {
    apikey: SUPABASE_KEY,
    'Content-Type': 'application/json',
  };
  // Legacy JWT anon keys also accept Authorization Bearer; modern sb_publishable_ keys use apikey only.
  if (SUPABASE_KEY.startsWith('eyJ')) {
    h.Authorization = `Bearer ${SUPABASE_KEY}`;
  }
  return h;
}

export function generateLiveRoomId(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const arr = new Uint8Array(12);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => chars[b % chars.length]).join('');
}

export async function pushLiveTrip(roomId: string, group: GroupTab): Promise<boolean> {
  if (!isCloudSyncEnabled()) return false;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/upsert_settl_trip`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({
        p_id: roomId,
        p_payload: group,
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
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_settl_trip`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ p_id: roomId }),
    });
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
