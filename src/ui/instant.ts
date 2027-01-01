// 2-Tap Instant Split Tab:
// Open app -> type/tap ₹ amount -> tap people count (2..8) -> live scannable UPI QR immediately!
// Zero group setup, zero login, inline math (850+120), GST/tip chips, QR screenshot scan to save your UPI ID.

import { decodeUpiQrFromImage, evalQuickMath } from '../core/smart.ts';
import { getState, promoteInstantSplit, saveMyProfile } from '../core/store.ts';
import {
  buildMultiAppUpiLinks,
  buildUpiUri,
  extractVpaFromInput,
  formatMoney,
  isValidUpiId,
  POPULAR_UPI_HANDLES,
  renderBrandedQrCardBlob,
  renderUpiQrDataUrl,
  shareQrCard,
} from '../core/upi.ts';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

let rawAmt = '1200';
let people = 4;
let taxPct = 0;
let roundUp = true;
let quickNote = 'Dinner split';

export function renderInstantSplitTab(
  host: HTMLElement,
  toast: (msg: string) => void,
  copyText: (text: string, label?: string) => Promise<void>,
) {
  const st = getState();
  const baseAmt = evalQuickMath(rawAmt);
  const totalWithTax = Math.round(baseAmt * (1 + taxPct / 100) * 100) / 100;
  const rawEach = people > 0 ? totalWithTax / people : 0;
  const perPerson = roundUp ? Math.ceil(rawEach) : Math.round(rawEach * 100) / 100;
  const hasUpi = isValidUpiId(st.myUpi);
  const upiParams = { pa: st.myUpi, pn: st.myName || 'Friend', am: perPerson > 0 ? perPerson : undefined, tn: quickNote };
  const upiUri = hasUpi ? buildUpiUri(upiParams) : '';
  const appLinks = hasUpi ? buildMultiAppUpiLinks(upiParams) : [];

  host.innerHTML = `
    <div class="split-layout">
      <!-- Left: 2-Tap Controls -->
      <section class="panel" style="padding:22px">
        <div class="panel-title">
          <span>2-Tap Instant Split</span>
          <span class="pill pill-pos">Zero Setup</span>
        </div>

        <div>
          <label style="font-size:0.78rem;font-weight:600;color:var(--text-secondary);display:block;margin-bottom:6px">
            Total Bill ₹ (supports inline math like 850+120)
          </label>
          <input
            class="input mono"
            id="inst-amt"
            type="text"
            inputmode="decimal"
            value="${esc(rawAmt)}"
            placeholder="1200 or 850+120"
            style="font-size:1.75rem;font-weight:700;min-height:56px;padding:10px 14px"
          />
          <div class="handle-strip" style="margin-top:8px">
            ${[500, 1000, 1500, 2000, 3000, 5000]
              .map((v) => `<button type="button" class="pill mono" data-set-amt="${v}">₹${v.toLocaleString('en-IN')}</button>`)
              .join('')}
            <button type="button" class="pill mono" data-add-amt="100">+100</button>
            <button type="button" class="pill mono" data-add-amt="500">+500</button>
          </div>
        </div>

        <div>
          <div class="row" style="justify-content:space-between;margin-bottom:6px">
            <span style="font-size:0.78rem;font-weight:600;color:var(--text-secondary)">Split Between</span>
            <button type="button" class="pill ${roundUp ? 'pill-active' : ''}" data-action="toggle-round" style="font-size:0.72rem;padding:2px 9px">
              ${roundUp ? '✓ Round up ₹' : 'Exact paise'}
            </button>
          </div>
          <div class="row">
            ${[2, 3, 4, 5, 6, 8]
              .map(
                (n) =>
                  `<button type="button" class="btn ${people === n ? 'btn-primary' : ''}" data-ppl="${n}" style="flex:1;min-width:48px">${n}</button>`,
              )
              .join('')}
            <button type="button" class="btn" data-ppl-inc style="min-width:48px">+</button>
          </div>
        </div>

        <div class="row">
          <span style="font-size:0.78rem;color:var(--text-secondary)">GST / Tip:</span>
          ${[0, 5, 10, 18]
            .map((t) => `<button type="button" class="pill ${taxPct === t ? 'pill-active' : ''}" data-tax="${t}">${t === 0 ? 'None' : `+${t}%`}</button>`)
            .join('')}
        </div>

        <div class="row">
          <input class="input" id="inst-note" value="${esc(quickNote)}" placeholder="Note (e.g. Dinner, Cab, Movie)" style="flex:1" />
        </div>

        <div class="item-row" style="background:var(--accent-soft);border-color:var(--accent)">
          <div>
            <div style="font-size:0.76rem;color:var(--text-secondary)">Each person pays (${people} people)</div>
            <div class="mono" style="font-size:1.85rem;font-weight:700;color:var(--accent)" data-el="inst-each">${formatMoney(perPerson, 'INR')}</div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" data-action="save-trip">Save to Trip Tab →</button>
        </div>
      </section>

      <!-- Right: Live Scannable UPI QR Card -->
      <section class="panel" style="align-items:center;text-align:center;padding:22px">
        <div class="pill pill-active">Friends Scan Your Screen to Pay</div>
        ${
          hasUpi
            ? `
          <div class="mono" style="font-size:1.65rem;font-weight:700;color:var(--accent)" data-el="qr-amt">${formatMoney(perPerson, 'INR')} each</div>
          <div class="qr-frame">
            <img data-el="inst-qr" alt="Live UPI QR" width="225" height="225" />
            <div class="mono" style="font-size:0.82rem;font-weight:600">${esc(st.myUpi)}</div>
          </div>
          ${
            perPerson > 2000
              ? `<div class="warn-note">Live camera scan works up to ₹1,00,000. For WhatsApp gallery scans (&gt;₹2,000), share your UPI ID text below.</div>`
              : ''
          }
          <div class="upi-app-grid" style="width:100%">
            ${appLinks.slice(0, 6).map((a) => `<a class="upi-app-btn" href="${esc(a.url)}">${esc(a.label)}</a>`).join('')}
          </div>
          <div class="row" style="width:100%;justify-content:center">
            <button type="button" class="btn btn-primary btn-sm" data-action="share-wa" style="flex:1">Share on WhatsApp</button>
            <button type="button" class="btn btn-sm" data-action="share-qr">Share QR PNG</button>
            <button type="button" class="btn btn-sm" data-action="copy-vpa">Copy UPI</button>
          </div>
          <button type="button" data-action="edit-my-upi" style="font-size:0.78rem;color:var(--text-muted);text-decoration:underline">
            Change saved UPI (${esc(st.myUpi)})
          </button>`
            : `
          <div style="font-size:0.9rem;color:var(--text-secondary);max-width:340px">
            Save your UPI ID once so friends can scan & pay <strong>${formatMoney(perPerson, 'INR')}</strong> straight from your screen.
          </div>
          <form id="inst-upi-form" style="width:100%;display:flex;flex-direction:column;gap:8px;text-align:left">
            <input class="input" id="inst-my-name" value="${esc(st.myName)}" placeholder="Your Name (e.g. Abhi)" required />
            <input class="input mono" id="inst-my-upi" value="${esc(st.myUpi)}" placeholder="yourname@oksbi (or paste upi:// link)" required />
            <div class="handle-strip" data-el="inst-handles"></div>
            <div class="row">
              <button class="btn btn-primary" type="submit" style="flex:1">Save & Show Live QR</button>
              <label class="btn" style="cursor:pointer" title="Upload your GPay/PhonePe QR screenshot to auto-fill">
                Upload QR
                <input type="file" accept="image/*" id="inst-qr-upload" hidden />
              </label>
            </div>
          </form>`
        }
      </section>
    </div>
  `;

  if (hasUpi && upiUri) {
    void renderUpiQrDataUrl(upiUri, 250).then((url) => {
      const img = host.querySelector<HTMLImageElement>('[data-el="inst-qr"]');
      if (img) img.src = url;
    });
  }

  // Bind amount & controls
  const amtEl = host.querySelector<HTMLInputElement>('#inst-amt')!;
  amtEl.addEventListener('input', () => {
    rawAmt = amtEl.value;
    const nextBase = evalQuickMath(rawAmt);
    const nextTotal = Math.round(nextBase * (1 + taxPct / 100) * 100) / 100;
    const nextEach = people > 0 ? (roundUp ? Math.ceil(nextTotal / people) : Math.round((nextTotal / people) * 100) / 100) : 0;
    const eachEl = host.querySelector('[data-el="inst-each"]');
    if (eachEl) eachEl.textContent = formatMoney(nextEach, 'INR');
    const qrAmtEl = host.querySelector('[data-el="qr-amt"]');
    if (qrAmtEl) qrAmtEl.textContent = `${formatMoney(nextEach, 'INR')} each`;
    if (hasUpi && nextEach > 0) {
      const u = buildUpiUri({ pa: st.myUpi, pn: st.myName || 'Friend', am: nextEach, tn: quickNote });
      void renderUpiQrDataUrl(u, 250).then((url) => {
        const img = host.querySelector<HTMLImageElement>('[data-el="inst-qr"]');
        if (img) img.src = url;
      });
    }
  });

  host.querySelectorAll<HTMLElement>('[data-set-amt]').forEach((b) =>
    b.addEventListener('click', () => {
      rawAmt = b.dataset.setAmt!;
      renderInstantSplitTab(host, toast, copyText);
    }),
  );
  host.querySelectorAll<HTMLElement>('[data-add-amt]').forEach((b) =>
    b.addEventListener('click', () => {
      const cur = evalQuickMath(rawAmt);
      rawAmt = String(cur + Number(b.dataset.addAmt));
      renderInstantSplitTab(host, toast, copyText);
    }),
  );
  host.querySelectorAll<HTMLElement>('[data-ppl]').forEach((b) =>
    b.addEventListener('click', () => {
      people = Number(b.dataset.ppl);
      renderInstantSplitTab(host, toast, copyText);
    }),
  );
  host.querySelector('[data-ppl-inc]')?.addEventListener('click', () => {
    people += 1;
    renderInstantSplitTab(host, toast, copyText);
  });
  host.querySelectorAll<HTMLElement>('[data-tax]').forEach((b) =>
    b.addEventListener('click', () => {
      taxPct = Number(b.dataset.tax);
      renderInstantSplitTab(host, toast, copyText);
    }),
  );
  host.querySelector('[data-action="toggle-round"]')?.addEventListener('click', () => {
    roundUp = !roundUp;
    renderInstantSplitTab(host, toast, copyText);
  });
  host.querySelector('#inst-note')?.addEventListener('input', (e) => {
    quickNote = (e.target as HTMLInputElement).value;
  });
  host.querySelector('[data-action="save-trip"]')?.addEventListener('click', () => {
    if (totalWithTax <= 0) {
      toast('Enter a bill amount first');
      return;
    }
    promoteInstantSplit(totalWithTax, people, quickNote || 'Quick Split');
    toast('Saved to Trip Tab!');
  });

  // UPI QR actions
  host.querySelector('[data-action="copy-vpa"]')?.addEventListener('click', () => void copyText(st.myUpi, 'UPI ID copied'));
  host.querySelector('[data-action="share-wa"]')?.addEventListener('click', () => {
    const msg = [
      `*${quickNote || 'Bill Split'}* (${people} people)`,
      `Total: ${formatMoney(totalWithTax, 'INR')}`,
      `Your share: *${formatMoney(perPerson, 'INR')}*`,
      `UPI ID: \`${st.myUpi}\``,
      '',
      `Split with Settl: ${window.location.origin}${window.location.pathname}`,
    ].join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  });
  host.querySelector('[data-action="share-qr"]')?.addEventListener('click', async () => {
    const blob = await renderBrandedQrCardBlob({
      title: `${quickNote || 'Quick Split'} (${people} people)`,
      subtitle: `Pay ${st.myName || 'Friend'}`,
      amountLabel: formatMoney(perPerson, 'INR'),
      vpa: st.myUpi,
      uri: upiUri,
    });
    const r = await shareQrCard(blob, 'settl-split-qr.png', `Your share: ${formatMoney(perPerson, 'INR')} (${st.myUpi})`);
    toast(r === 'shared' ? 'Shared QR card' : 'Downloaded QR card PNG');
  });
  host.querySelector('[data-action="edit-my-upi"]')?.addEventListener('click', () => {
    const next = window.prompt('Update your UPI ID:', st.myUpi);
    if (next !== null) saveMyProfile(st.myName, extractVpaFromInput(next));
  });

  // First-time UPI setup handles + QR screenshot upload
  const hStrip = host.querySelector<HTMLElement>('[data-el="inst-handles"]');
  const upiIn = host.querySelector<HTMLInputElement>('#inst-my-upi');
  if (hStrip && upiIn) {
    hStrip.innerHTML = POPULAR_UPI_HANDLES.map((h) => `<button type="button" class="pill" data-h="${h}" style="font-size:0.72rem;padding:2px 8px">${h}</button>`).join('');
    hStrip.querySelectorAll<HTMLElement>('[data-h]').forEach((b) =>
      b.addEventListener('click', () => {
        const base = upiIn.value.trim().split('@')[0] || 'name';
        upiIn.value = `${base}${b.dataset.h}`;
      }),
    );
  }
  host.querySelector<HTMLInputElement>('#inst-qr-upload')?.addEventListener('change', async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const parsed = await decodeUpiQrFromImage(file);
    if (parsed) {
      saveMyProfile(parsed.pn || st.myName || 'You', parsed.pa);
      toast(`Imported UPI ID: ${parsed.pa}`);
    } else {
      toast('Could not read QR on this browser. Type your UPI ID or tap a handle chip.');
    }
  });
  host.querySelector('#inst-upi-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const nm = (host.querySelector('#inst-my-name') as HTMLInputElement).value.trim();
    const vp = extractVpaFromInput((host.querySelector('#inst-my-upi') as HTMLInputElement).value);
    if (!isValidUpiId(vp)) {
      toast('Enter a valid UPI ID (e.g. abhi@oksbi)');
      return;
    }
    saveMyProfile(nm, vp);
    toast('Saved your UPI ID locally!');
  });
}
