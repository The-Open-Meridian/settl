import type { Expense, GroupTab, Member } from '../config.ts';
import {
  deleteMyCloudTrip,
  fetchCloudProfile,
  generateEditKey,
  generateLiveRoomId,
  getAuthUser,
  isCloudSyncEnabled,
  listMyCloudTrips,
  pushLiveTrip,
  saveCloudProfile,
} from './cloud.ts';
import { decodeGroupFromHash } from './upi.ts';

export type ActiveTab = 'instant' | 'split' | 'paylink';

export interface SettlState {
  groups: GroupTab[];
  activeGroupId: string | null;
  activeTab: ActiveTab;
  theme: 'light' | 'dark';
  myName: string;
  myUpi: string;
  myPhone: string;
}

const STORAGE_KEY = 'settl.state.v2';

export function createSampleTripGroup(): GroupTab {
  return {
    id: `demo-${Date.now().toString(36)}`,
    name: 'Goa Weekend (Sample)',
    currency: 'INR',
    members: [
      { id: 'm1', name: 'Aarav', upi: 'aarav@oksbi' },
      { id: 'm2', name: 'Priya', upi: 'priya@okhdfcbank' },
      { id: 'm3', name: 'Rohan', upi: 'rohan@okicici' },
      { id: 'm4', name: 'Meera', upi: 'meera@okaxis' },
    ],
    expenses: [
      {
        id: 'e1',
        title: 'Beach Villa Stay (2 nights)',
        amount: 9600,
        paidBy: 'm2',
        category: 'stay',
        splitMode: 'equal',
        splits: { m1: 1, m2: 1, m3: 1, m4: 1 },
        createdAt: Date.now() - 86_400_000,
      },
      {
        id: 'e2',
        title: 'Seafood Dinner & Drinks',
        amount: 3400,
        paidBy: 'm1',
        category: 'food',
        splitMode: 'equal',
        splits: { m1: 1, m2: 1, m3: 1, m4: 1 },
        createdAt: Date.now() - 40_000_000,
      },
      {
        id: 'e3',
        title: 'Scooter Rentals & Fuel',
        amount: 1800,
        paidBy: 'm3',
        category: 'travel',
        splitMode: 'equal',
        splits: { m1: 1, m2: 1, m3: 1, m4: 1 },
        createdAt: Date.now() - 10_000_000,
      },
    ],
    settledKeys: [],
    createdAt: Date.now(),
  };
}

function loadState(): SettlState {
  let state: SettlState = {
    groups: [],
    activeGroupId: null,
    activeTab: 'instant',
    theme: 'light',
    myName: '',
    myUpi: '',
    myPhone: '',
  };

  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SettlState>;
        state = {
          ...state,
          groups: Array.isArray(parsed.groups) ? parsed.groups : [],
          activeGroupId: parsed.activeGroupId ?? (parsed.groups?.[0]?.id || null),
          theme: parsed.theme === 'dark' ? 'dark' : 'light',
          myName: typeof parsed.myName === 'string' ? parsed.myName : '',
          myUpi: typeof parsed.myUpi === 'string' ? parsed.myUpi : '',
          myPhone: typeof parsed.myPhone === 'string' ? parsed.myPhone : '',
        };
      }
    } catch {
      // ignore
    }
  }

  // If opened via a shared trip URL (#s=...), import it directly!
  if (typeof window !== 'undefined' && window.location.hash.includes('s=')) {
    const shared = decodeGroupFromHash(window.location.hash);
    if (shared) {
      state.groups = [shared, ...state.groups];
      state.activeGroupId = shared.id;
      state.activeTab = 'split';
      window.history.replaceState({}, '', window.location.pathname + window.location.search);
    }
  }

  return state;
}

let state: SettlState = loadState();
const listeners = new Set<() => void>();

function persist() {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

function emit(pushCloud = false) {
  persist();
  if (pushCloud && isCloudSyncEnabled()) {
    const active = getActiveGroup();
    if (active?.cloudId && !active.readOnly) {
      void pushLiveTrip(active.cloudId, active, active.cloudEditKey);
    }
  }
  for (const fn of listeners) fn();
}

export function attachCloudRoomId(roomId: string, editKey?: string): void {
  mutateActiveGroup((g) => ({
    ...g,
    cloudId: roomId,
    cloudEditKey: editKey ?? g.cloudEditKey,
    readOnly: false,
  }));
}

export function upsertCloudGroup(group: GroupTab): void {
  const idx = state.groups.findIndex((g) => (group.cloudId && g.cloudId === group.cloudId) || g.id === group.id);
  if (idx >= 0) {
    const existing = state.groups[idx];
    const merged: GroupTab = {
      ...group,
      cloudEditKey: group.cloudEditKey ?? existing.cloudEditKey,
      readOnly: group.cloudEditKey || existing.cloudEditKey ? false : Boolean(group.readOnly),
    };
    const next = [...state.groups];
    next[idx] = merged;
    state = { ...state, groups: next, activeGroupId: merged.id, activeTab: 'split' };
  } else {
    state = { ...state, groups: [group, ...state.groups], activeGroupId: group.id, activeTab: 'split' };
  }
  emit(false);
}

export async function hydrateFromGoogleAccount(): Promise<void> {
  const user = getAuthUser();
  if (!user || !isCloudSyncEnabled()) return;

  const [profile, cloudTrips] = await Promise.all([fetchCloudProfile(), listMyCloudTrips()]);

  let changed = false;
  if (profile) {
    const nextName = profile.displayName || state.myName || user.name;
    const nextUpi = profile.upiId || state.myUpi;
    const nextPhone = profile.phone || state.myPhone;
    if (nextName !== state.myName || nextUpi !== state.myUpi || nextPhone !== state.myPhone) {
      state = { ...state, myName: nextName, myUpi: nextUpi, myPhone: nextPhone };
      changed = true;
    }
  } else if (!state.myName && user.name) {
    state = { ...state, myName: user.name };
    changed = true;
  }

  if (cloudTrips.length > 0) {
    const nextGroups = [...state.groups];
    for (const remote of cloudTrips) {
      const idx = nextGroups.findIndex((g) => (remote.cloudId && g.cloudId === remote.cloudId) || g.id === remote.id);
      if (idx >= 0) nextGroups[idx] = { ...remote, cloudEditKey: nextGroups[idx].cloudEditKey, readOnly: false };
      else nextGroups.push(remote);
    }
    state = {
      ...state,
      groups: nextGroups,
      activeGroupId: state.activeGroupId || nextGroups[0]?.id || null,
    };
    changed = true;
  }

  if (changed) emit(false);
}

export function getState(): SettlState {
  return state;
}

export function getActiveGroup(): GroupTab | null {
  if (!state.activeGroupId) return state.groups[0] || null;
  return state.groups.find((g) => g.id === state.activeGroupId) || state.groups[0] || null;
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setTab(tab: ActiveTab): void {
  state = { ...state, activeTab: tab };
  emit();
}

export function toggleTheme(): void {
  state = { ...state, theme: state.theme === 'dark' ? 'light' : 'dark' };
  emit();
}

export function saveMyProfile(name: string, upi: string, phone?: string): void {
  state = {
    ...state,
    myName: name.trim(),
    myUpi: upi.trim(),
    myPhone: phone !== undefined ? phone.trim() : state.myPhone,
  };
  if (getAuthUser() && isCloudSyncEnabled()) {
    void saveCloudProfile(state.myName, state.myUpi, state.myPhone);
  }
  emit();
}

export function promoteInstantSplit(totalAmount: number, peopleCount: number, title = 'Quick Split'): void {
  const members: Member[] = [
    { id: 'm1', name: state.myName || 'You', upi: state.myUpi || undefined },
    ...Array.from({ length: Math.max(1, peopleCount - 1) }, (_, i) => ({ id: `m${i + 2}`, name: `Friend ${i + 2}` })),
  ];
  const splits: Record<string, number> = {};
  for (const m of members) splits[m.id] = 1;
  const id = `g-${Date.now().toString(36)}`;
  const g: GroupTab = {
    id,
    name: title.trim() || 'Quick Split',
    currency: 'INR',
    members,
    expenses: [
      {
        id: `e-${Date.now().toString(36)}`,
        title: title.trim() || 'Bill',
        amount: totalAmount,
        paidBy: 'm1',
        category: 'food',
        splitMode: 'equal',
        splits,
        createdAt: Date.now(),
      },
    ],
    settledKeys: [],
    createdAt: Date.now(),
  };
  state = { ...state, groups: [g, ...state.groups], activeGroupId: id, activeTab: 'split' };
  emit();
}

export function selectGroup(id: string): void {
  state = { ...state, activeGroupId: id };
  emit();
}

export function loadDemoGroup(): void {
  const demo = createSampleTripGroup();
  state = { ...state, groups: [demo, ...state.groups], activeGroupId: demo.id, activeTab: 'split' };
  emit();
}

export function createGroup(name: string, currency: GroupTab['currency'] = 'INR', members?: Member[]): void {
  const id = `g-${Date.now().toString(36)}`;
  const signedIn = Boolean(getAuthUser() && isCloudSyncEnabled());
  const g: GroupTab = {
    id,
    cloudId: signedIn ? generateLiveRoomId() : undefined,
    cloudEditKey: signedIn ? generateEditKey() : undefined,
    readOnly: false,
    name: name.trim() || 'New Split',
    currency,
    members:
      members && members.length >= 2
        ? members
        : [
            { id: 'm1', name: state.myName || 'You', upi: state.myUpi || undefined },
            { id: 'm2', name: 'Friend' },
          ],
    expenses: [],
    settledKeys: [],
    createdAt: Date.now(),
  };
  state = { ...state, groups: [g, ...state.groups], activeGroupId: id, activeTab: 'split' };
  emit(signedIn);
}

export function deleteGroup(id: string): void {
  const target = state.groups.find((g) => g.id === id);
  if (target?.cloudId && getAuthUser() && isCloudSyncEnabled()) {
    void deleteMyCloudTrip(target.cloudId);
  }
  const remaining = state.groups.filter((g) => g.id !== id);
  state = {
    ...state,
    groups: remaining,
    activeGroupId: state.activeGroupId === id ? remaining[0]?.id || null : state.activeGroupId,
  };
  emit();
}

function mutateActiveGroup(fn: (g: GroupTab) => GroupTab): void {
  if (!state.activeGroupId) return;
  state = {
    ...state,
    groups: state.groups.map((g) => (g.id === state.activeGroupId ? fn(g) : g)),
  };
  emit(true);
}

export function addMember(name: string, upi?: string): void {
  const id = `m-${Date.now().toString(36)}`;
  mutateActiveGroup((g) => ({
    ...g,
    members: [...g.members, { id, name: name.trim(), upi: upi?.trim() || undefined }],
  }));
}

export function updateMemberUpi(memberId: string, upi: string): void {
  mutateActiveGroup((g) => ({
    ...g,
    members: g.members.map((m) => (m.id === memberId ? { ...m, upi: upi.trim() || undefined } : m)),
  }));
}

export function removeMember(memberId: string): void {
  mutateActiveGroup((g) => {
    if (g.members.length <= 2) return g;
    return {
      ...g,
      members: g.members.filter((m) => m.id !== memberId),
      expenses: g.expenses.filter((e) => e.paidBy !== memberId),
    };
  });
}

export function addExpense(exp: Omit<Expense, 'id' | 'createdAt'>): void {
  const id = `e-${Date.now().toString(36)}`;
  mutateActiveGroup((g) => ({
    ...g,
    expenses: [{ ...exp, id, createdAt: Date.now() }, ...g.expenses],
  }));
}

export function removeExpense(expenseId: string): void {
  mutateActiveGroup((g) => ({
    ...g,
    expenses: g.expenses.filter((e) => e.id !== expenseId),
  }));
}

export function toggleSettled(key: string): void {
  mutateActiveGroup((g) => {
    const exists = g.settledKeys.includes(key);
    return {
      ...g,
      settledKeys: exists ? g.settledKeys.filter((k) => k !== key) : [...g.settledKeys, key],
    };
  });
}
