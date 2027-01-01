import '@fontsource-variable/inter';
import './styles/theme.css';

import { APP_CONFIG, CATEGORIES, type ExpenseCategory, type SplitMode } from './config.ts';
import {
  computeBalances,
  computeCategoryBreakdown,
  computeItemizedSplits,
  computeMinTransfers,
  getTotalSpend,
  type ReceiptLineItem,
  type Transfer,
} from './core/settle.ts';
import {
  addExpense,
  addMember,
  attachCloudRoomId,
  createGroup,
  deleteGroup,
  getActiveGroup,
  getState,
  hydrateFromGoogleAccount,
  loadDemoGroup,
  removeExpense,
  removeMember,
  saveMyProfile,
  selectGroup,
  setTab,
  subscribe,
  toggleSettled,
  toggleTheme,
  updateMemberUpi,
  upsertCloudGroup,
} from './core/store.ts';
import {
  buildLiveTripUrl,
  fetchLiveTrip,
  generateEditKey,
  generateLiveRoomId,
  getAuthUser,
  handleAuthCallback,
  isCloudSyncEnabled,
  pushLiveTrip,
  signOutGoogle,
  startGoogleSignIn,
} from './core/cloud.ts';
import {
  canPickPhoneContacts,
  decodePayPageHash,
  decodeUpiQrFromImage,
  parseNaturalExpense,
  pickPhoneContacts,
} from './core/smart.ts';
import { renderInstantSplitTab } from './ui/instant.ts';
import { renderPayPageBuilderTab, renderPayPageCheckout } from './ui/paypage.ts';

import {
  buildMultiAppUpiLinks,
  buildUpiUri,
  buildWhatsAppNudgeUrl,
  encodeGroupShareUrl,
  exportGroupCsv,
  extractVpaFromInput,
  formatMoney,
  formatWhatsAppSummary,
  isValidUpiId,
  POPULAR_UPI_HANDLES,
  renderBrandedQrCardBlob,
  renderUpiQrDataUrl,
  shareQrCard,
} from './core/upi.ts';

type UiSplitMode = SplitMode | 'itemized';

const EXPENSE_PRESETS: Array<{ label: string; cat: ExpenseCategory }> = [
  { label: 'Dinner', cat: 'food' },
  { label: 'Cab / Auto', cat: 'travel' },
  { label: 'Drinks', cat: 'drinks' },
  { label: 'Chai / Coffee', cat: 'food' },
  { label: 'Hotel / Stay', cat: 'stay' },
  { label: 'Fuel', cat: 'travel' },
  { label: 'Groceries', cat: 'food' },
  { label: 'Tickets', cat: 'other' },
];

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function showToast(msg: string) {
  document.getElementById('settl-toast')?.remove();
  const d = document.createElement('div');
  d.id = 'settl-toast';
  d.className = 'toast';
  d.textContent = msg;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 2500);
}

async function copyText(text: string, label = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  showToast(label);
}

function downloadText(text: string, filename: string, mime = 'text/csv') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Standalone Shared Pay-Link Page (?pay=1&pa=...&pn=...&am=...&tn=...)
async function renderSharedPayPage(params: URLSearchParams) {
  const pa = params.get('pa') || '';
  const pn = params.get('pn') || 'Payee';
  const am = Number(params.get('am') || 0);
  const tn = params.get('tn') || '';
  const uri = buildUpiUri({ pa, pn, am: am > 0 ? am : undefined, tn });
  const appLinks = buildMultiAppUpiLinks({ pa, pn, am: am > 0 ? am : undefined, tn });
  const qr = await renderUpiQrDataUrl(uri, 260);
  const root = document.getElementById('app')!;
  root.innerHTML = `
    <div style="min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:20px">
      <div class="panel" style="max-width:440px;width:100%;text-align:center;align-items:center">
        <div class="pill pill-active">${APP_CONFIG.name} · Multi-App UPI Pay</div>
        <h1 style="margin:4px 0 0;font-size:1.35rem">Pay ${esc(pn)}</h1>
        ${am > 0 ? `<div class="mono" style="font-size:2rem;font-weight:700;color:var(--accent)">${formatMoney(am, 'INR')}</div>` : ''}
        ${tn ? `<div style="font-size:0.86rem;color:var(--text-secondary)">${esc(tn)}</div>` : ''}
        <div class="qr-frame">
          <img src="${qr}" alt="UPI QR Code" width="230" height="230" />
          <div class="mono" style="font-size:0.82rem;font-weight:600">${esc(pa)}</div>
        </div>
        <div class="upi-app-grid" style="width:100%">
          ${appLinks.map((a) => `<a class="upi-app-btn" href="${esc(a.url)}">${esc(a.label)}</a>`).join('')}
        </div>
        ${am > 2000 ? `<div class="warn-note">NPCI caps gallery QR scans at ₹2,000. For ${formatMoney(am, 'INR')}, tap Copy UPI ID or scan live from another screen.</div>` : ''}
        <div class="row" style="width:100%;justify-content:center">
          <button class="btn btn-primary" id="sp-copy" style="flex:1">Copy UPI ID</button>
          <button class="btn" id="sp-share-qr">Share QR Card</button>
        </div>
        <a href="${window.location.origin}${window.location.pathname}" style="font-size:0.8rem;color:var(--text-muted)">Split a bill or create your own UPI link on ${APP_CONFIG.name} →</a>
      </div>
    </div>
  `;
  document.getElementById('sp-copy')?.addEventListener('click', () => void copyText(pa, 'UPI ID copied. Paste in any UPI app'));
  document.getElementById('sp-share-qr')?.addEventListener('click', async () => {
    const blob = await renderBrandedQrCardBlob({
      title: tn || 'UPI Payment',
      subtitle: `Pay ${pn}`,
      amountLabel: am > 0 ? formatMoney(am, 'INR') : 'Any Amount',
      vpa: pa,
      uri,
    });
    const r = await shareQrCard(blob, `settl-upi-${pn.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`, `Pay ${pn} (${pa})`);
    showToast(r === 'shared' ? 'Shared QR card' : 'Downloaded QR card PNG');
  });
}

// Interactive UI state
let payModal: { fromName: string; toName: string; toUpi: string; toId: string; amount: number; note: string; transferKey: string } | null = null;
let viewingAsId: string | null = null;
let expSplitMode: UiSplitMode = 'equal';
let expIncluded = new Set<string>();
let expCustomSplits: Record<string, string> = {};
let receiptItems: ReceiptLineItem[] = [];

function applyTheme() {
  const th = getState().theme;
  document.documentElement.dataset.theme = th;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', th === 'dark' ? '#141213' : '#faf7f3');
}

function attachHandleHelper(input: HTMLInputElement, stripEl: HTMLElement) {
  stripEl.innerHTML = POPULAR_UPI_HANDLES.map((h) => `<button type="button" class="pill" data-handle="${h}" style="font-size:0.72rem;padding:2px 8px">${h}</button>`).join('');
  stripEl.querySelectorAll<HTMLElement>('[data-handle]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const base = input.value.trim().split('@')[0] || 'name';
      input.value = `${base}${btn.dataset.handle}`;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    }),
  );
  input.addEventListener('paste', () => {
    setTimeout(() => {
      const extracted = extractVpaFromInput(input.value);
      if (extracted !== input.value) {
        input.value = extracted;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        showToast('Extracted UPI ID from link');
      }
    }, 0);
  });
}

function renderEmptyOnboarding(host: HTMLElement) {
  const st = getState();
  host.innerHTML = `
    <div style="max-width:620px;margin:16px auto;display:flex;flex-direction:column;gap:16px">
      <section class="panel" style="padding:26px">
        <div>
          <h1 style="margin:0 0 6px;font-size:1.55rem;letter-spacing:-0.025em">Start a Split in 5 Seconds.</h1>
          <p style="margin:0;color:var(--text-secondary);font-size:0.92rem">
            No login, no daily limits, no ads. Split trips, dinners, or flatmate bills and settle up via any UPI app.
          </p>
        </div>

        <div class="handle-strip">
          ${['Friday Dinner', 'Weekend Trip', 'Flatmates', 'Office Lunch', 'Movie & Snacks']
            .map((t) => `<button type="button" class="pill" data-ob-preset="${esc(t)}">${esc(t)}</button>`)
            .join('')}
        </div>

        <form id="ob-form" style="display:flex;flex-direction:column;gap:12px">
          <div>
            <label style="font-size:0.8rem;font-weight:600;display:block;margin-bottom:4px">Trip or Bill Name</label>
            <input class="input" name="groupName" id="ob-name" placeholder="e.g. Goa Trip, Friday Dinner, Flat 402" required />
          </div>
          <div>
            <label style="font-size:0.8rem;font-weight:600;display:block;margin-bottom:4px">People (comma-separated, first person is you)</label>
            <input class="input" name="people" id="ob-people" placeholder="e.g. Abhi, Rahul, Priya, Sneha" required />
          </div>
          <div>
            <label style="font-size:0.8rem;font-weight:600;display:block;margin-bottom:4px">Your UPI ID (optional, saved locally for future splits)</label>
            <input class="input mono" name="myUpi" id="ob-upi" value="${esc(st.myUpi)}" placeholder="yourname@oksbi" />
            <div class="handle-strip" data-el="ob-handles" style="margin-top:6px"></div>
          </div>
          <div class="row" style="margin-top:4px">
            <button class="btn btn-primary" type="submit" style="flex:1">Start Splitting →</button>
            <button class="btn" type="button" data-action="go-paylink">Just Make UPI QR</button>
          </div>
          <div style="text-align:center;padding-top:4px">
            <button type="button" data-action="load-demo" style="font-size:0.8rem;color:var(--text-muted);text-decoration:underline">
              Want to see how it works first? Preview a sample trip
            </button>
          </div>
        </form>
      </section>
    </div>
  `;

  const obUpi = host.querySelector<HTMLInputElement>('#ob-upi')!;
  const obHandles = host.querySelector<HTMLElement>('[data-el="ob-handles"]')!;
  attachHandleHelper(obUpi, obHandles);

  host.querySelectorAll<HTMLElement>('[data-ob-preset]').forEach((b) =>
    b.addEventListener('click', () => {
      const inp = host.querySelector<HTMLInputElement>('#ob-name');
      if (inp) inp.value = b.dataset.obPreset!;
      host.querySelector<HTMLInputElement>('#ob-people')?.focus();
    }),
  );

  host.querySelector('[data-action="go-paylink"]')?.addEventListener('click', () => setTab('paylink'));
  host.querySelector('[data-action="load-demo"]')?.addEventListener('click', () => loadDemoGroup());

  host.querySelector('#ob-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target as HTMLFormElement);
    const groupName = String(fd.get('groupName') || '').trim();
    const rawPeople = String(fd.get('people') || '');
    const myUpi = extractVpaFromInput(String(fd.get('myUpi') || '').trim());
    const names = rawPeople
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length < 2) {
      showToast('Enter at least 2 names separated by commas');
      return;
    }
    if (myUpi) saveMyProfile(names[0], myUpi);
    else saveMyProfile(names[0], st.myUpi);

    const members = names.map((n, idx) => ({
      id: `m${idx + 1}`,
      name: n,
      upi: idx === 0 && myUpi ? myUpi : undefined,
    }));
    createGroup(groupName, 'INR', members);
  });
}

function renderSplitTab(host: HTMLElement) {
  const st = getState();
  const group = getActiveGroup();
  if (!group) {
    renderEmptyOnboarding(host);
    return;
  }
  const balances = computeBalances(group);
  const transfers = computeMinTransfers(balances);
  const total = getTotalSpend(group);
  const perPerson = group.members.length > 0 ? total / group.members.length : 0;
  const memberMap = new Map(group.members.map((m) => [m.id, m]));
  const remainingTransfers = transfers.filter((t) => !group.settledKeys.includes(t.key)).length;
  const catBreakdown = computeCategoryBreakdown(group);
  const shareUrl = encodeGroupShareUrl(group);

  if (expIncluded.size === 0 || ![...expIncluded].some((id) => memberMap.has(id))) {
    expIncluded = new Set(group.members.map((m) => m.id));
  }
  if (receiptItems.length === 0) {
    receiptItems = [{ name: 'Starter / Dish 1', price: 0, memberIds: group.members.map((m) => m.id) }];
  }
  if (viewingAsId && !memberMap.has(viewingAsId)) viewingAsId = null;

  // Personalized banner when "Viewing as" a member
  let personalBannerHtml = '';
  if (viewingAsId) {
    const me = memberMap.get(viewingAsId)!;
    const myPay = transfers.filter((t) => t.fromId === viewingAsId && !group.settledKeys.includes(t.key));
    const myGet = transfers.filter((t) => t.toId === viewingAsId && !group.settledKeys.includes(t.key));
    personalBannerHtml = `
      <div class="panel" style="margin-bottom:14px;border-color:var(--accent);background:var(--accent-soft)">
        <div class="row" style="justify-content:space-between">
          <div>
            <strong>Hi ${esc(me.name)}!</strong>
            <span style="margin-left:8px;font-size:0.86rem">
              ${
                myPay.length > 0
                  ? `You owe ${myPay.map((t) => `<strong>${esc(memberMap.get(t.toId)?.name || '')} ${formatMoney(t.amount, group.currency)}</strong>`).join(', ')}`
                  : myGet.length > 0
                    ? `You get back ${myGet.map((t) => `<strong>${formatMoney(t.amount, group.currency)}</strong> from ${esc(memberMap.get(t.fromId)?.name || '')}`).join(', ')}`
                    : 'You are completely settled up!'
              }
            </span>
          </div>
          ${myPay.length > 0 ? `<button class="btn btn-primary btn-sm" data-pay-upi="${esc(myPay[0].key)}">Pay Now via UPI</button>` : ''}
        </div>
      </div>
    `;
  }

  host.innerHTML = `
    <!-- Group Switcher + Share Strip -->
    <div class="row" style="justify-content:space-between;margin-bottom:12px">
      <div class="row">
        ${st.groups.map((g) => `<button class="pill ${g.id === group.id ? 'pill-active' : ''}" data-sel-group="${esc(g.id)}">${esc(g.name)}</button>`).join('')}
        <button class="btn btn-sm" data-action="new-group">+ New Trip / Bill</button>
      </div>
      <div class="row">
        <button class="btn btn-sm" data-action="export-csv">CSV</button>
        <button class="btn btn-sm" data-action="copy-wa">WhatsApp</button>
        <button class="btn btn-primary btn-sm" data-action="share-url">Share View Link</button>
        ${!group.readOnly && isCloudSyncEnabled() ? `<button class="btn btn-sm" data-action="share-edit-url" title="Trusted friends with this link can also add or edit expenses">Co-Edit Link</button>` : ''}
        <button class="btn btn-sm" data-action="del-group" title="Delete group">×</button>
      </div>
    </div>

    ${
      group.readOnly
        ? `<div class="panel" style="margin-bottom:12px;border-color:var(--accent);padding:10px 14px;font-size:0.84rem">
             <strong>View &amp; Pay Only</strong> · Live-synced from the trip creator. You can view balances and pay via UPI; ask for the <strong>Co-Edit Link</strong> to add or edit expenses.
           </div>`
        : ''
    }

    <!-- "Viewing As" Personalization Strip -->
    <div class="row" style="margin-bottom:14px;font-size:0.8rem;color:var(--text-secondary)">
      <span>Viewing as:</span>
      <button class="pill ${viewingAsId === null ? 'pill-active' : ''}" data-view-as="">Everyone</button>
      ${group.members.map((m) => `<button class="pill ${viewingAsId === m.id ? 'pill-active' : ''}" data-view-as="${esc(m.id)}">${esc(m.name)}</button>`).join('')}
    </div>

    ${personalBannerHtml}

    <!-- Hero Summary -->
    <div class="hero-summary">
      <div class="stat-card">
        <div class="stat-label">Total Group Spend</div>
        <div class="stat-val mono">${formatMoney(total, group.currency)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Avg Per Person (${group.members.length})</div>
        <div class="stat-val mono">${formatMoney(perPerson, group.currency)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Transfers To Settle</div>
        <div class="stat-val mono" style="color:${remainingTransfers === 0 ? 'var(--pos-fg)' : 'var(--accent)'}">
          ${remainingTransfers === 0 ? 'All Settled ✓' : `${remainingTransfers} pending`}
        </div>
      </div>
    </div>

    <div class="split-layout">
      <!-- Left: Quick Add Expense (<5s) + Feed + Category Insights -->
      <div style="display:flex;flex-direction:column;gap:16px">
        <section class="panel">
          <div class="panel-title">
            <span>Add Expense</span>
            <div class="row">
              ${(['equal', 'exact', 'shares', 'itemized'] as UiSplitMode[])
                .map(
                  (m) =>
                    `<button class="pill ${expSplitMode === m ? 'pill-active' : ''}" data-smode="${m}">${m === 'equal' ? 'Equal' : m === 'exact' ? 'Exact ₹' : m === 'shares' ? 'Shares' : 'Itemized'}</button>`,
                )
                .join('')}
            </div>
          </div>

          <!-- 1-Line Natural Expense Omni-Bar ("dinner 2400 rahul") -->
          <form id="omni-exp-form" class="row" style="padding:8px 10px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border-subtle)">
            <input class="input" id="omni-exp-in" placeholder='Fast 1-line add: "dinner 2400 rahul" or "cab 350+50"' style="flex:1;min-height:36px;padding:6px 10px;font-size:0.86rem" autocomplete="off" />
            <button class="btn btn-primary btn-sm" type="submit">Quick Add</button>
          </form>

          <!-- 1-Tap Indian Context Presets (<5s entry) -->
          <div class="handle-strip">
            ${EXPENSE_PRESETS.map((p) => `<button type="button" class="pill" data-preset="${esc(p.label)}|${p.cat}">${esc(p.label)}</button>`).join('')}
          </div>

          <form id="exp-form" style="display:flex;flex-direction:column;gap:10px">
            <div class="row">
              <input class="input" name="title" id="exp-title" placeholder="What was it for? (or tap preset above)" style="flex:2;min-width:170px" required />
              ${
                expSplitMode !== 'itemized'
                  ? `<input class="input mono" name="amount" id="exp-amt" type="number" inputmode="decimal" step="0.01" min="1" placeholder="₹ Amount" style="flex:1;min-width:115px" required />`
                  : ''
              }
            </div>
            <div class="row">
              <select class="select" name="paidBy" style="flex:1;min-width:135px">
                ${group.members.map((m) => `<option value="${esc(m.id)}" ${viewingAsId === m.id ? 'selected' : ''}>Paid by ${esc(m.name)}</option>`).join('')}
              </select>
              <select class="select" name="category" id="exp-cat" style="flex:1;min-width:120px">
                ${CATEGORIES.map((c) => `<option value="${c.id}">${c.label}</option>`).join('')}
              </select>
              <input class="input mono" name="taxPct" id="exp-tax" type="number" min="0" max="50" step="0.5" placeholder="+GST/Tip %" style="width:112px" />
            </div>

            ${
              expSplitMode === 'itemized'
                ? `
              <div style="display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border-subtle)">
                <div class="row" style="justify-content:space-between;font-size:0.78rem;color:var(--text-secondary)">
                  <strong>Itemized Receipt Lines (GST/Tip auto-prorated)</strong>
                  <button type="button" class="btn btn-sm" data-action="add-item">+ Dish / Item</button>
                </div>
                ${receiptItems
                  .map(
                    (it, idx) => `
                  <div style="display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:8px;background:var(--bg-surface);border:1px solid var(--border-subtle)">
                    <div class="row">
                      <input class="input" data-it-name="${idx}" value="${esc(it.name)}" placeholder="Dish / Item" style="flex:2;min-height:34px;padding:4px 8px;font-size:0.84rem" />
                      <input class="input mono" data-it-price="${idx}" type="number" inputmode="decimal" min="0" step="1" value="${it.price || ''}" placeholder="₹ Price" style="width:92px;min-height:34px;padding:4px 8px;font-size:0.84rem" />
                      ${receiptItems.length > 1 ? `<button type="button" class="btn btn-sm" data-del-item="${idx}">×</button>` : ''}
                    </div>
                    <div class="row">
                      ${group.members
                        .map((m) => {
                          const on = it.memberIds.includes(m.id);
                          return `<button type="button" class="pill ${on ? 'pill-active' : ''}" data-it-mem="${idx}:${esc(m.id)}" style="padding:2px 9px;font-size:0.74rem">${on ? '✓ ' : ''}${esc(m.name)}</button>`;
                        })
                        .join('')}
                    </div>
                  </div>`,
                  )
                  .join('')}
                <div class="row">
                  <input class="input mono" name="discountAmt" type="number" min="0" step="1" placeholder="Discount / Coupon ₹ (optional)" style="flex:1;min-height:36px;font-size:0.84rem" />
                </div>
              </div>`
                : `
              <div>
                <div style="font-size:0.78rem;color:var(--text-secondary);margin-bottom:6px">
                  ${expSplitMode === 'equal' ? 'Tap names to include/exclude from split:' : expSplitMode === 'exact' ? 'Enter exact amount per person:' : 'Enter shares (e.g. 2 for couple, 1 for solo):'}
                </div>
                <div class="row">
                  ${group.members
                    .map((m) => {
                      if (expSplitMode === 'equal') {
                        const on = expIncluded.has(m.id);
                        return `<button type="button" class="pill ${on ? 'pill-active' : ''}" data-inc="${esc(m.id)}">${on ? '✓ ' : ''}${esc(m.name)}</button>`;
                      }
                      const defVal = expCustomSplits[m.id] ?? (expSplitMode === 'shares' ? '1' : '');
                      return `<div style="display:flex;align-items:center;gap:6px;background:var(--bg-subtle);padding:4px 8px;border-radius:8px;border:1px solid var(--border-subtle)">
                        <span style="font-size:0.8rem;font-weight:550">${esc(m.name)}</span>
                        <input class="input mono" data-csplit="${esc(m.id)}" type="number" step="0.01" min="0" value="${esc(defVal)}" style="width:76px;min-height:30px;padding:3px 6px;font-size:0.82rem" />
                      </div>`;
                    })
                    .join('')}
                </div>
              </div>`
            }

            <button class="btn btn-primary" type="submit">+ Add Expense</button>
          </form>
        </section>

        <!-- Expenses List -->
        <section class="panel">
          <div class="panel-title"><span>Expenses (${group.expenses.length})</span></div>
          ${
            group.expenses.length === 0
              ? `<div style="color:var(--text-muted);font-size:0.88rem">No expenses yet. Add your first expense above!</div>`
              : group.expenses
                  .map((e) => {
                    const payer = memberMap.get(e.paidBy);
                    return `
                      <div class="item-row">
                        <div style="min-width:0">
                          <div style="font-weight:600">${esc(e.title)}</div>
                          <div style="font-size:0.78rem;color:var(--text-secondary)">
                            Paid by <strong>${esc(payer?.name || '?')}</strong> · ${e.category} · ${e.splitMode}
                          </div>
                        </div>
                        <div class="row">
                          <strong class="mono">${formatMoney(e.amount, group.currency)}</strong>
                          <button class="btn btn-sm" data-del-exp="${esc(e.id)}" title="Delete expense">×</button>
                        </div>
                      </div>`;
                  })
                  .join('')
          }
        </section>

        <!-- Category Spend Insights (Free forever) -->
        ${
          catBreakdown.length > 0
            ? `
          <section class="panel">
            <div class="panel-title"><span>Spend Breakdown</span><span class="mono" style="font-size:0.78rem;color:var(--text-muted)">${formatMoney(total, group.currency)}</span></div>
            ${catBreakdown
              .map(
                (c) => `
              <div>
                <div class="row" style="justify-content:space-between;font-size:0.82rem;margin-bottom:4px">
                  <span style="text-transform:capitalize;font-weight:550">${esc(c.category)}</span>
                  <span class="mono">${formatMoney(c.amount, group.currency)} (${c.pct}%)</span>
                </div>
                <div class="bar-track"><div class="bar-fill" style="width:${c.pct}%"></div></div>
              </div>`,
              )
              .join('')}
          </section>`
            : ''
        }
      </div>

      <!-- Right: Multi-App UPI Settle Up + People & UPI Handle Autocomplete -->
      <div style="display:flex;flex-direction:column;gap:16px">
        <section class="panel" style="border-color:var(--accent)">
          <div class="panel-title">
            <span>Settle Up via UPI</span>
            <span class="pill pill-active">${transfers.length} min transfer(s)</span>
          </div>
          ${
            transfers.length === 0
              ? `<div class="pill pill-pos" style="justify-content:center;padding:10px">Everyone is settled up!</div>`
              : transfers
                  .map((t: Transfer) => {
                    const from = memberMap.get(t.fromId);
                    const to = memberMap.get(t.toId);
                    const isPaid = group.settledKeys.includes(t.key);
                    const nudgeUrl = buildWhatsAppNudgeUrl({
                      groupName: group.name,
                      fromName: from?.name || 'Friend',
                      toName: to?.name || 'Payee',
                      toUpi: to?.upi,
                      amount: t.amount,
                      currency: group.currency,
                      shareUrl,
                    });
                    return `
                      <div class="item-row ${isPaid ? 'is-paid' : ''}" style="flex-direction:column;align-items:stretch;gap:8px">
                        <div class="row" style="justify-content:space-between">
                          <div class="row">
                            <span class="avatar">${initials(from?.name || '?')}</span>
                            <div>
                              <div style="font-weight:600">${esc(from?.name || '?')} → ${esc(to?.name || '?')}</div>
                              <div class="mono" style="font-size:0.74rem;color:var(--text-secondary)">${to?.upi ? esc(to.upi) : 'Add UPI ID for 1-tap pay'}</div>
                            </div>
                          </div>
                          <strong class="mono" style="font-size:1.05rem;color:var(--accent)">${formatMoney(t.amount, group.currency)}</strong>
                        </div>
                        <div class="row" style="justify-content:flex-end">
                          ${!isPaid ? `<a class="btn btn-sm" href="${esc(nudgeUrl)}" target="_blank" rel="noopener">WhatsApp Nudge</a>` : ''}
                          <button class="btn btn-sm" data-mark-paid="${esc(t.key)}">${isPaid ? '✓ Paid (Undo)' : 'Mark Paid'}</button>
                          ${!isPaid ? `<button class="btn btn-primary btn-sm" data-pay-upi="${esc(t.key)}">Pay via UPI</button>` : ''}
                        </div>
                      </div>`;
                  })
                  .join('')
          }
        </section>

        <!-- People & Net Balances -->
        <section class="panel">
          <div class="panel-title"><span>People & UPI IDs</span></div>
          ${balances
            .map((b) => {
              const m = memberMap.get(b.memberId)!;
              const pillCls = b.net > 0.01 ? 'pill-pos' : b.net < -0.01 ? 'pill-neg' : '';
              const netLabel =
                b.net > 0.01
                  ? `Gets ${formatMoney(b.net, group.currency)}`
                  : b.net < -0.01
                    ? `Owes ${formatMoney(-b.net, group.currency)}`
                    : 'Settled';
              return `
                <div class="item-row">
                  <div class="row" style="min-width:0">
                    <span class="avatar">${initials(m.name)}</span>
                    <div style="min-width:0">
                      <div style="font-weight:600">${esc(m.name)}</div>
                      <div class="mono" style="font-size:0.74rem;color:var(--text-secondary)">${esc(m.upi || 'No UPI ID')}</div>
                    </div>
                  </div>
                  <div class="row">
                    <span class="pill ${pillCls} mono">${netLabel}</span>
                    <button class="btn btn-sm" data-edit-upi="${esc(m.id)}" title="Set UPI ID">UPI</button>
                    ${group.members.length > 2 ? `<button class="btn btn-sm" data-del-mem="${esc(m.id)}" title="Remove member">×</button>` : ''}
                  </div>
                </div>`;
            })
            .join('')}

          <form id="mem-form" style="display:flex;flex-direction:column;gap:6px">
            <div class="row">
              <input class="input" name="name" placeholder="Add person" style="flex:1;min-width:110px" required />
              <input class="input mono" name="upi" id="mem-upi-in" placeholder="UPI ID (optional)" style="flex:1;min-width:130px" />
              <button class="btn btn-sm" type="submit">+ Add</button>
              <label class="btn btn-sm" style="cursor:pointer" title="Upload friend's UPI QR screenshot to auto-add Name + UPI ID">
                Upload QR
                <input type="file" accept="image/*" id="mem-qr-upload" hidden />
              </label>
              ${canPickPhoneContacts() ? `<button class="btn btn-sm" type="button" data-action="pick-contacts">Contacts</button>` : ''}
            </div>
            <div class="handle-strip" data-el="mem-handles"></div>
          </form>
        </section>
      </div>
    </div>
  `;

  // Wire 1-Line Natural Expense Omni-Bar
  host.querySelector('#omni-exp-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = host.querySelector<HTMLInputElement>('#omni-exp-in')!;
    const parsed = parseNaturalExpense(inp.value, group.members);
    if (!parsed) {
      showToast('Try: "dinner 2400 rahul" or "cab 350"');
      return;
    }
    const splits: Record<string, number> = {};
    for (const m of group.members) splits[m.id] = 1;
    addExpense({
      title: parsed.title,
      amount: parsed.amount,
      paidBy: parsed.paidById || viewingAsId || group.members[0].id,
      category: parsed.category,
      splitMode: 'equal',
      splits,
    });
    inp.value = '';
    showToast(`Added ${parsed.title} (${formatMoney(parsed.amount, group.currency)})`);
  });

  // Wire Contact Picker on Android Chrome
  host.querySelector('[data-action="pick-contacts"]')?.addEventListener('click', async () => {
    const picked = await pickPhoneContacts();
    for (const name of picked) addMember(name);
    if (picked.length) showToast(`Added ${picked.length} contact(s)`);
  });

  // Wire UPI handle chips on Add Member
  const memUpiIn = host.querySelector<HTMLInputElement>('#mem-upi-in');
  const memHandles = host.querySelector<HTMLElement>('[data-el="mem-handles"]');
  if (memUpiIn && memHandles) attachHandleHelper(memUpiIn, memHandles);

  // Wire Presets
  host.querySelectorAll<HTMLElement>('[data-preset]').forEach((b) =>
    b.addEventListener('click', () => {
      const [label, cat] = b.dataset.preset!.split('|');
      const titleEl = host.querySelector<HTMLInputElement>('#exp-title');
      const catEl = host.querySelector<HTMLSelectElement>('#exp-cat');
      if (titleEl) titleEl.value = label;
      if (catEl) catEl.value = cat;
      host.querySelector<HTMLInputElement>('#exp-amt')?.focus();
    }),
  );

  // Wire View As
  host.querySelectorAll<HTMLElement>('[data-view-as]').forEach((b) =>
    b.addEventListener('click', () => {
      viewingAsId = b.dataset.viewAs || null;
      render();
    }),
  );

  // Group controls
  host.querySelectorAll<HTMLElement>('[data-sel-group]').forEach((b) =>
    b.addEventListener('click', () => {
      expIncluded = new Set();
      receiptItems = [];
      viewingAsId = null;
      selectGroup(b.dataset.selGroup!);
    }),
  );
  host.querySelector('[data-action="new-group"]')?.addEventListener('click', () => {
    const name = window.prompt('Trip or bill name (e.g. "Manali Trip", "Friday Dinner", "Flat 402"):');
    if (name?.trim()) createGroup(name.trim());
  });
  host.querySelector('[data-action="del-group"]')?.addEventListener('click', () => {
    if (window.confirm(`Delete "${group.name}"?`)) deleteGroup(group.id);
  });
  host.querySelector('[data-action="copy-wa"]')?.addEventListener('click', () => {
    void copyText(formatWhatsAppSummary(group, transfers), 'WhatsApp summary copied!');
  });
  host.querySelector('[data-action="share-url"]')?.addEventListener('click', async () => {
    if (isCloudSyncEnabled()) {
      const roomId = group.cloudId || generateLiveRoomId();
      const editKey = group.cloudEditKey || (group.readOnly ? undefined : generateEditKey());
      if (!group.readOnly && (!group.cloudId || !group.cloudEditKey)) {
        attachCloudRoomId(roomId, editKey);
      }
      const ok = group.readOnly ? true : await pushLiveTrip(roomId, { ...group, cloudId: roomId }, editKey);
      if (ok) {
        void copyText(buildLiveTripUrl(roomId), 'View & Pay live link copied! (Read-only for friends)');
        return;
      }
    }
    void copyText(shareUrl, 'Shareable live trip link copied!');
  });
  host.querySelector('[data-action="share-edit-url"]')?.addEventListener('click', async () => {
    if (!isCloudSyncEnabled() || group.readOnly) return;
    const roomId = group.cloudId || generateLiveRoomId();
    const editKey = group.cloudEditKey || generateEditKey();
    if (!group.cloudId || !group.cloudEditKey) attachCloudRoomId(roomId, editKey);
    const ok = await pushLiveTrip(roomId, { ...group, cloudId: roomId }, editKey);
    if (ok) {
      void copyText(buildLiveTripUrl(roomId, editKey), 'Co-Edit link copied! Anyone with it can add expenses.');
    } else {
      showToast('Could not sync trip right now. Try again.');
    }
  });
  host.querySelector('[data-action="export-csv"]')?.addEventListener('click', () => {
    downloadText(exportGroupCsv(group), `${group.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`);
    showToast('Exported CSV');
  });

  // Split mode & itemized handlers
  host.querySelectorAll<HTMLElement>('[data-smode]').forEach((b) =>
    b.addEventListener('click', () => {
      expSplitMode = b.dataset.smode as UiSplitMode;
      render();
    }),
  );
  host.querySelectorAll<HTMLElement>('[data-inc]').forEach((b) =>
    b.addEventListener('click', () => {
      const id = b.dataset.inc!;
      if (expIncluded.has(id) && expIncluded.size > 1) expIncluded.delete(id);
      else expIncluded.add(id);
      render();
    }),
  );
  host.querySelectorAll<HTMLInputElement>('[data-csplit]').forEach((inp) =>
    inp.addEventListener('input', () => { expCustomSplits[inp.dataset.csplit!] = inp.value; }),
  );
  host.querySelector('[data-action="add-item"]')?.addEventListener('click', () => {
    receiptItems.push({ name: `Item ${receiptItems.length + 1}`, price: 0, memberIds: group.members.map((m) => m.id) });
    render();
  });
  host.querySelectorAll<HTMLElement>('[data-del-item]').forEach((b) =>
    b.addEventListener('click', () => {
      receiptItems.splice(Number(b.dataset.delItem), 1);
      render();
    }),
  );
  host.querySelectorAll<HTMLInputElement>('[data-it-name]').forEach((inp) =>
    inp.addEventListener('input', () => { receiptItems[Number(inp.dataset.itName)].name = inp.value; }),
  );
  host.querySelectorAll<HTMLInputElement>('[data-it-price]').forEach((inp) =>
    inp.addEventListener('input', () => { receiptItems[Number(inp.dataset.itPrice)].price = Number(inp.value) || 0; }),
  );
  host.querySelectorAll<HTMLElement>('[data-it-mem]').forEach((b) =>
    b.addEventListener('click', () => {
      const [idxStr, mid] = b.dataset.itMem!.split(':');
      const it = receiptItems[Number(idxStr)];
      if (it.memberIds.includes(mid) && it.memberIds.length > 1) {
        it.memberIds = it.memberIds.filter((x) => x !== mid);
      } else if (!it.memberIds.includes(mid)) {
        it.memberIds.push(mid);
      }
      render();
    }),
  );

  // Add Expense Submit
  host.querySelector('#exp-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target as HTMLFormElement);
    const title = String(fd.get('title') || '').trim();
    const taxPct = Number(fd.get('taxPct') || 0);
    const paidBy = String(fd.get('paidBy') || group.members[0].id);
    const category = String(fd.get('category') || 'other') as ExpenseCategory;
    if (!title) return;

    if (expSplitMode === 'itemized') {
      const discountAmt = Number(fd.get('discountAmt') || 0);
      const { total: itemTotal, splits } = computeItemizedSplits(receiptItems, taxPct, discountAmt);
      if (itemTotal <= 0) {
        showToast('Enter at least one item price');
        return;
      }
      addExpense({
        title: `${title} (${receiptItems.length} items)`,
        amount: itemTotal,
        paidBy,
        category,
        splitMode: 'exact',
        splits,
      });
      receiptItems = [];
      showToast(`Added itemized bill ${formatMoney(itemTotal, group.currency)}`);
      return;
    }

    const baseAmt = Number(fd.get('amount') || 0);
    const amount = Math.round(baseAmt * (1 + Math.max(0, taxPct) / 100) * 100) / 100;
    if (amount <= 0) return;

    const splits: Record<string, number> = {};
    if (expSplitMode === 'equal') {
      for (const m of group.members) splits[m.id] = expIncluded.has(m.id) ? 1 : 0;
    } else {
      for (const m of group.members) splits[m.id] = Number(expCustomSplits[m.id] || (expSplitMode === 'shares' ? 1 : 0));
    }

    addExpense({ title: taxPct > 0 ? `${title} (+${taxPct}%)` : title, amount, paidBy, category, splitMode: expSplitMode, splits });
    expCustomSplits = {};
    showToast(`Added ${formatMoney(amount, group.currency)}`);
  });

  host.querySelectorAll<HTMLElement>('[data-del-exp]').forEach((b) =>
    b.addEventListener('click', () => removeExpense(b.dataset.delExp!)),
  );
  host.querySelectorAll<HTMLElement>('[data-mark-paid]').forEach((b) =>
    b.addEventListener('click', () => toggleSettled(b.dataset.markPaid!)),
  );
  host.querySelectorAll<HTMLElement>('[data-pay-upi]').forEach((b) =>
    b.addEventListener('click', () => {
      const tr = transfers.find((x) => x.key === b.dataset.payUpi);
      if (!tr) return;
      const from = memberMap.get(tr.fromId);
      const to = memberMap.get(tr.toId);
      if (!to) return;
      payModal = {
        fromName: from?.name || 'You',
        toName: to.name,
        toUpi: to.upi || '',
        toId: to.id,
        amount: tr.amount,
        note: `${group.name} settle`,
        transferKey: tr.key,
      };
      render();
    }),
  );

  host.querySelectorAll<HTMLElement>('[data-edit-upi]').forEach((b) =>
    b.addEventListener('click', () => {
      const m = memberMap.get(b.dataset.editUpi!);
      if (!m) return;
      const upi = window.prompt(`Enter UPI ID for ${m.name} (e.g. name@oksbi, name@ybl, name@ptsbi):`, m.upi || '');
      if (upi !== null) updateMemberUpi(m.id, extractVpaFromInput(upi));
    }),
  );
  host.querySelectorAll<HTMLElement>('[data-del-mem]').forEach((b) =>
    b.addEventListener('click', () => removeMember(b.dataset.delMem!)),
  );
  host.querySelector<HTMLInputElement>('#mem-qr-upload')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const parsed = await decodeUpiQrFromImage(file);
    if (parsed) {
      addMember(parsed.pn || parsed.pa.split('@')[0], parsed.pa);
      expIncluded = new Set();
      showToast(`Added ${parsed.pn || parsed.pa.split('@')[0]} (${parsed.pa}) from QR!`);
    } else {
      showToast('No UPI QR found in that image.');
    }
  });
  host.querySelector('#mem-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target as HTMLFormElement);
    const name = String(fd.get('name') || '').trim();
    const upi = extractVpaFromInput(String(fd.get('upi') || '').trim());
    if (name) {
      addMember(name, upi);
      expIncluded = new Set();
    }
  });
}

function renderPayModal(root: HTMLElement) {
  if (!payModal) return;
  const pm = payModal;
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  const hasValid = isValidUpiId(pm.toUpi);
  const upiParams = { pa: pm.toUpi, pn: pm.toName, am: pm.amount, tn: pm.note };
  const uri = hasValid ? buildUpiUri(upiParams) : '';
  const appLinks = hasValid ? buildMultiAppUpiLinks(upiParams) : [];

  wrap.innerHTML = `
    <div class="modal-card" role="dialog" aria-label="Pay via UPI">
      <div class="row" style="justify-content:space-between">
        <strong>${esc(pm.fromName)} → ${esc(pm.toName)}</strong>
        <button class="btn btn-sm" data-close-modal>Close</button>
      </div>
      <div class="mono" style="font-size:1.9rem;font-weight:700;color:var(--accent)">${formatMoney(pm.amount, 'INR')}</div>
      ${
        hasValid
          ? `
        <div class="qr-frame" style="margin:0 auto">
          <img data-el="modal-qr" alt="UPI QR" width="210" height="210" />
          <div class="mono" style="font-size:0.8rem;font-weight:600">${esc(pm.toUpi)}</div>
        </div>
        <div class="upi-app-grid">
          ${appLinks.map((a) => `<a class="upi-app-btn" href="${esc(a.url)}">${esc(a.label)}</a>`).join('')}
        </div>
        ${
          pm.amount > 2000
            ? `<div class="warn-note"><strong>NPCI ₹2,000 Gallery Cap:</strong> For ${formatMoney(pm.amount, 'INR')}, tap <strong>Copy UPI ID</strong> to pay directly in your UPI app, or scan this QR live from another screen.</div>`
            : ''
        }
        <div class="row" style="justify-content:center">
          <button class="btn btn-primary btn-sm" data-copy-vpa style="flex:1">Copy UPI ID</button>
          <button class="btn btn-sm" data-share-qr style="flex:1">Share QR Card</button>
        </div>
        <button class="btn btn-pos" data-confirm-paid>✓ Mark as Paid</button>`
          : `
        <div style="font-size:0.86rem;color:var(--text-secondary)">Enter ${esc(pm.toName)}'s UPI ID or upload their QR screenshot:</div>
        <input class="input mono" id="modal-upi-in" placeholder="name@oksbi" value="${esc(pm.toUpi)}" />
        <div class="handle-strip" data-el="modal-handles"></div>
        <div class="row">
          <button class="btn btn-primary" data-save-upi style="flex:1">Save UPI ID</button>
          <label class="btn" style="cursor:pointer">
            Upload QR
            <input type="file" accept="image/*" id="modal-qr-upload" hidden />
          </label>
        </div>`
      }
    </div>
  `;

  if (hasValid) {
    void renderUpiQrDataUrl(uri, 240).then((url) => {
      const img = wrap.querySelector<HTMLImageElement>('[data-el="modal-qr"]');
      if (img) img.src = url;
    });
  } else {
    const inp = wrap.querySelector<HTMLInputElement>('#modal-upi-in');
    const hs = wrap.querySelector<HTMLElement>('[data-el="modal-handles"]');
    if (inp && hs) attachHandleHelper(inp, hs);
  }

  wrap.addEventListener('click', (e) => {
    if (e.target === wrap) { payModal = null; render(); }
  });
  wrap.querySelector('[data-close-modal]')?.addEventListener('click', () => { payModal = null; render(); });
  wrap.querySelector('[data-copy-vpa]')?.addEventListener('click', () => void copyText(pm.toUpi, `Copied ${pm.toUpi}. Paste in your UPI app`));
  wrap.querySelector('[data-share-qr]')?.addEventListener('click', async () => {
    const blob = await renderBrandedQrCardBlob({
      title: pm.note,
      subtitle: `${pm.fromName} pays ${pm.toName}`,
      amountLabel: formatMoney(pm.amount, 'INR'),
      vpa: pm.toUpi,
      uri,
    });
    const r = await shareQrCard(blob, `settl-${pm.toName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`, `${pm.fromName} → ${pm.toName}: ${formatMoney(pm.amount, 'INR')}`);
    showToast(r === 'shared' ? 'Shared QR card' : 'Saved QR card PNG');
  });
  wrap.querySelector('[data-confirm-paid]')?.addEventListener('click', () => {
    toggleSettled(pm.transferKey);
    payModal = null;
    showToast('Marked as settled!');
  });
  wrap.querySelector<HTMLInputElement>('#modal-qr-upload')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const parsed = await decodeUpiQrFromImage(file);
    if (parsed) {
      updateMemberUpi(pm.toId, parsed.pa);
      payModal = { ...pm, toUpi: parsed.pa };
      showToast(`Imported ${parsed.pa} from QR!`);
      render();
    } else {
      showToast('No UPI QR detected in that image.');
    }
  });
  wrap.querySelector('[data-save-upi]')?.addEventListener('click', () => {
    const val = extractVpaFromInput((wrap.querySelector('#modal-upi-in') as HTMLInputElement).value);
    if (!isValidUpiId(val)) {
      showToast('Enter a valid UPI ID (e.g. priya@oksbi)');
      return;
    }
    updateMemberUpi(pm.toId, val);
    payModal = { ...pm, toUpi: val };
    render();
  });

  root.appendChild(wrap);
}

function render() {
  applyTheme();
  const st = getState();
  const root = document.getElementById('app')!;
  root.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand">
            <svg width="24" height="24" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="var(--accent-soft)"/><path d="M18 22h28M18 32h20M18 42h12" stroke="var(--accent)" stroke-width="5" stroke-linecap="round"/><circle cx="45" cy="42" r="9" fill="var(--pos-fg)"/><path d="M41 42l2.8 2.8 5-5" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <span>${APP_CONFIG.name}</span>
          </div>
          <nav class="nav" aria-label="Main">
            <button class="nav-btn" data-tab="instant" ${st.activeTab === 'instant' ? 'aria-current="page"' : ''}>Instant Split</button>
            <button class="nav-btn" data-tab="split" ${st.activeTab === 'split' ? 'aria-current="page"' : ''}>Trip Tab</button>
            <button class="nav-btn" data-tab="paylink" ${st.activeTab === 'paylink' ? 'aria-current="page"' : ''}>Pay Page</button>
          </nav>
          <div class="topbar-actions">
            ${
              (() => {
                const user = getAuthUser();
                if (user) {
                  return `<span class="pill pill-pos hide-sm" title="Signed in as ${esc(user.email)} (permanent cloud sync)">${esc(user.name.split(' ')[0])} · Synced</span>
                          <button class="btn btn-sm" data-action="sign-out">Sign Out</button>`;
                }
                if (isCloudSyncEnabled()) {
                  return `<button class="btn btn-sm" data-action="google-signin" title="Optional: save your UPI ID & trips permanently across devices">Google Sign-In</button>`;
                }
                return `<span class="pill pill-pos hide-sm">0% Fees · Zero Login</span>`;
              })()
            }
            <button class="btn btn-sm" data-action="theme">${st.theme === 'dark' ? 'Light' : 'Dark'}</button>
          </div>
        </div>
      </header>

      <main class="main" data-el="host"></main>

      <footer class="footer">
        <div class="footer-inner">
          <span><strong>${APP_CONFIG.name}</strong> by ${APP_CONFIG.org} · Multi-app UPI settle-up, itemized splits, zero ads.</span>
          <span class="mono">GPay · PhonePe · Paytm · BHIM · CRED</span>
        </div>
      </footer>
    </div>
  `;

  root.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => setTab(b.dataset.tab as 'instant' | 'split' | 'paylink')),
  );
  root.querySelector('[data-action="theme"]')?.addEventListener('click', toggleTheme);
  root.querySelector('[data-action="google-signin"]')?.addEventListener('click', () => {
    void startGoogleSignIn();
  });
  root.querySelector('[data-action="sign-out"]')?.addEventListener('click', async () => {
    await signOutGoogle();
    showToast('Signed out. Local trips remain on this device.');
    render();
  });

  const host = root.querySelector<HTMLElement>('[data-el="host"]')!;
  if (st.activeTab === 'instant') renderInstantSplitTab(host, showToast, copyText);
  else if (st.activeTab === 'split') renderSplitTab(host);
  else renderPayPageBuilderTab(host, showToast, copyText);

  renderPayModal(root);
}

const urlParams = new URLSearchParams(window.location.search);
const sharedPayPage = decodePayPageHash(window.location.hash);
const liveRoomId = urlParams.get('live');
const liveEditKey = urlParams.get('key') || undefined;

if (sharedPayPage) {
  applyTheme();
  renderPayPageCheckout(document.getElementById('app')!, sharedPayPage, showToast, copyText);
} else if (urlParams.get('pay') === '1' && urlParams.get('pa')) {
  void renderSharedPayPage(urlParams);
} else {
  subscribe(render);
  render();
  void handleAuthCallback().then(async (user) => {
    if (user) {
      await hydrateFromGoogleAccount();
      render();
    }
  });
  if (liveRoomId && isCloudSyncEnabled()) {
    const syncOnce = async () => {
      const remote = await fetchLiveTrip(liveRoomId);
      if (remote) {
        upsertCloudGroup({
          ...remote.group,
          cloudId: liveRoomId,
          cloudEditKey: liveEditKey,
          readOnly: !liveEditKey && !getAuthUser(),
        });
      }
    };
    void syncOnce();
    window.setInterval(() => {
      if (!document.hidden) void syncOnce();
    }, 6000);
  }
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL || '/';
    void navigator.serviceWorker.register(`${base}sw.js`).catch(() => {});
  });
}
