// Razorpay-Style Serverless UPI Payment Page Builder & Shared Checkout View (#p=...)
// Includes 6 1-tap templates, pricing tiers, multi-UPI buttons, "I've Paid -> WhatsApp UTR Confirmation", and Print Standee.

import { APP_CONFIG } from '../config.ts';
import {
  buildPaidConfirmationWhatsApp,
  decodeUpiQrFromImage,
  encodePayPageUrl,
  PAY_PAGE_TEMPLATES,
  type PayPageConfig,
} from '../core/smart.ts';
import { getState, saveMyProfile } from '../core/store.ts';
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

function initials(name: string): string {
  const p = name.trim().split(/\s+/).filter(Boolean);
  return p.length >= 2 ? (p[0][0] + p[1][0]).toUpperCase() : (name.slice(0, 2) || 'UP').toUpperCase();
}

let draft: PayPageConfig = {
  pa: '',
  pn: '',
  subtitle: 'Direct UPI Payment',
  phone: '',
  mode: 'fixed',
  amount: 500,
  tiers: [
    { label: 'Basic', amount: 499 },
    { label: 'Standard', amount: 999 },
    { label: 'Pro', amount: 2499 },
  ],
  note: '',
};
let draftInitialized = false;

/**
 * Renders the full Razorpay-style Checkout Page when a payer opens a shared `#p=...` link.
 */
export function renderPayPageCheckout(
  root: HTMLElement,
  cfg: PayPageConfig,
  toast: (msg: string) => void,
  copyText: (text: string, label?: string) => Promise<void>,
) {
  let selectedAmt =
    cfg.mode === 'fixed'
      ? cfg.amount || 0
      : cfg.mode === 'tiers'
        ? cfg.tiers?.[0]?.amount || 0
        : 500;
  let showConfirm = false;
  let showTrustInfo = false;

  const paint = () => {
    const upiParams = { pa: cfg.pa, pn: cfg.pn || 'Payee', am: selectedAmt > 0 ? selectedAmt : undefined, tn: cfg.note || cfg.subtitle };
    const uri = buildUpiUri(upiParams);
    const appLinks = buildMultiAppUpiLinks(upiParams);

    root.innerHTML = `
      <div style="min-height:100dvh;padding:24px 16px 48px;max-width:960px;margin:0 auto">
        <div class="split-layout" style="align-items:start">
          <!-- Left: Payee Identity & Tiers / Amount -->
          <section class="panel" style="padding:24px">
            <div class="row" style="justify-content:space-between">
              <div class="row">
                <span class="avatar" style="width:42px;height:42px;font-size:0.95rem">${initials(cfg.pn)}</span>
                <div>
                  <h1 style="margin:0;font-size:1.3rem">${esc(cfg.pn)}</h1>
                  <div style="font-size:0.84rem;color:var(--text-secondary)">${esc(cfg.subtitle)}</div>
                </div>
              </div>
              <button class="pill pill-pos" data-action="trust-info">Direct UPI · 0% Fee</button>
            </div>

            ${
              showTrustInfo
                ? `<div class="warn-note" style="background:var(--pos-bg);color:var(--pos-fg)">
                    <strong>How this works:</strong> ${APP_CONFIG.name} only formats a standard NPCI UPI link & QR code. It never holds or touches your money. Verify <strong>${esc(cfg.pa)}</strong> inside your UPI app before entering your PIN.
                  </div>`
                : ''
            }

            ${
              cfg.mode === 'tiers' && cfg.tiers?.length
                ? `
              <div>
                <div style="font-size:0.8rem;font-weight:600;color:var(--text-secondary);margin-bottom:8px">Choose a plan / option:</div>
                <div style="display:flex;flex-direction:column;gap:8px">
                  ${cfg.tiers
                    .map(
                      (t) => `
                    <button type="button" class="item-row" data-tier-amt="${t.amount}" style="cursor:pointer;${selectedAmt === t.amount ? 'border-color:var(--accent);background:var(--accent-soft)' : ''}">
                      <strong>${esc(t.label)}</strong>
                      <strong class="mono" style="color:var(--accent)">${formatMoney(t.amount, 'INR')}</strong>
                    </button>`,
                    )
                    .join('')}
                </div>
              </div>`
                : cfg.mode === 'flexible'
                  ? `
              <div>
                <div style="font-size:0.8rem;font-weight:600;color:var(--text-secondary);margin-bottom:8px">Enter or pick amount (₹):</div>
                <input class="input mono" id="chk-amt" type="number" inputmode="decimal" min="1" value="${selectedAmt || ''}" style="font-size:1.4rem;font-weight:700" />
                <div class="row" style="margin-top:8px">
                  ${[100, 250, 500, 1000, 2000].map((v) => `<button type="button" class="pill mono ${selectedAmt === v ? 'pill-active' : ''}" data-tier-amt="${v}">₹${v}</button>`).join('')}
                </div>
              </div>`
                  : `
              <div class="item-row" style="background:var(--accent-soft);border-color:var(--accent)">
                <span>Amount Due</span>
                <strong class="mono" style="font-size:1.6rem;color:var(--accent)">${formatMoney(selectedAmt, 'INR')}</strong>
              </div>`
            }

            <div class="item-row">
              <div>
                <div style="font-size:0.74rem;color:var(--text-muted)">Payee UPI ID</div>
                <div class="mono" style="font-weight:600">${esc(cfg.pa)}</div>
              </div>
              <button class="btn btn-sm" data-action="copy-vpa">Copy UPI ID</button>
            </div>

            <div style="font-size:0.76rem;color:var(--text-muted)">
              Direct UPI Link · Powered by <a href="${window.location.origin}${window.location.pathname}">${APP_CONFIG.name}</a> · 0% Fee · No funds held
            </div>
          </section>

          <!-- Right: Checkout Execution Card -->
          <section class="panel" style="align-items:center;text-align:center;padding:24px;border-color:var(--accent)">
            <div class="mono" style="font-size:1.9rem;font-weight:700;color:var(--accent)">
              ${selectedAmt > 0 ? formatMoney(selectedAmt, 'INR') : 'Enter Amount'}
            </div>
            <div class="qr-frame">
              <img data-el="chk-qr" alt="UPI QR" width="220" height="220" />
              <div style="font-size:0.74rem;color:#57534e">Scan with GPay, PhonePe, Paytm, BHIM</div>
            </div>
            <div class="upi-app-grid" style="width:100%">
              ${appLinks.map((a) => `<a class="upi-app-btn" href="${esc(a.url)}">${esc(a.label)}</a>`).join('')}
            </div>
            ${
              selectedAmt > 2000
                ? `<div class="warn-note">For payments over ₹2,000, use <strong>Copy UPI ID</strong> or live camera scan (NPCI caps gallery QR scans at ₹2,000).</div>`
                : ''
            }
            <div class="row" style="width:100%">
              <button class="btn btn-sm" data-action="share-qr" style="flex:1">Save / Share QR</button>
              <button class="btn btn-pos btn-sm" data-action="open-confirm" style="flex:1">✓ I've Paid</button>
            </div>

            ${
              showConfirm
                ? `
              <form id="confirm-form" style="width:100%;display:flex;flex-direction:column;gap:8px;text-align:left;padding-top:10px;border-top:1px solid var(--border-subtle)">
                <strong style="font-size:0.86rem">Send Payment Confirmation on WhatsApp</strong>
                <input class="input" name="payerName" placeholder="Your Name" required />
                <input class="input mono" name="utr" placeholder="12-digit UTR / Ref No. (optional)" />
                <button class="btn btn-pos" type="submit">Send Confirmation on WhatsApp →</button>
              </form>`
                : ''
            }
          </section>
        </div>
      </div>
    `;

    void renderUpiQrDataUrl(uri, 250).then((url) => {
      const img = root.querySelector<HTMLImageElement>('[data-el="chk-qr"]');
      if (img) img.src = url;
    });

    root.querySelector('[data-action="trust-info"]')?.addEventListener('click', () => { showTrustInfo = !showTrustInfo; paint(); });
    root.querySelector('[data-action="copy-vpa"]')?.addEventListener('click', () => void copyText(cfg.pa, 'UPI ID copied'));
    root.querySelector('[data-action="open-confirm"]')?.addEventListener('click', () => { showConfirm = !showConfirm; paint(); });
    root.querySelectorAll<HTMLElement>('[data-tier-amt]').forEach((b) =>
      b.addEventListener('click', () => { selectedAmt = Number(b.dataset.tierAmt); paint(); }),
    );
    root.querySelector('#chk-amt')?.addEventListener('input', (e) => {
      selectedAmt = Number((e.target as HTMLInputElement).value) || 0;
      const u = buildUpiUri({ pa: cfg.pa, pn: cfg.pn, am: selectedAmt > 0 ? selectedAmt : undefined, tn: cfg.note || cfg.subtitle });
      void renderUpiQrDataUrl(u, 250).then((url) => {
        const img = root.querySelector<HTMLImageElement>('[data-el="chk-qr"]');
        if (img) img.src = url;
      });
    });
    root.querySelector('[data-action="share-qr"]')?.addEventListener('click', async () => {
      const blob = await renderBrandedQrCardBlob({
        title: cfg.subtitle,
        subtitle: `Pay ${cfg.pn}`,
        amountLabel: selectedAmt > 0 ? formatMoney(selectedAmt, 'INR') : 'Any Amount',
        vpa: cfg.pa,
        uri,
      });
      const r = await shareQrCard(blob, `settl-pay-${cfg.pn.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`, `Pay ${cfg.pn}`);
      toast(r === 'shared' ? 'Shared QR card' : 'Downloaded QR card PNG');
    });
    root.querySelector('#confirm-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target as HTMLFormElement);
      const wa = buildPaidConfirmationWhatsApp({
        payeeName: cfg.pn,
        payeePhone: cfg.phone,
        amount: selectedAmt,
        title: cfg.subtitle,
        utr: String(fd.get('utr') || ''),
        payerName: String(fd.get('payerName') || ''),
      });
      window.open(wa, '_blank', 'noopener');
    });
  };
  paint();
}

/**
 * Renders the Razorpay-Style Payment Page Builder tab inside the main app.
 */
export function renderPayPageBuilderTab(
  host: HTMLElement,
  toast: (msg: string) => void,
  copyText: (text: string, label?: string) => Promise<void>,
) {
  const st = getState();
  if (!draftInitialized) {
    draftInitialized = true;
    draft.pa = st.myUpi || '';
    draft.pn = st.myName || '';
    draft.phone = st.myPhone || '';
  }

  const paint = () => {
    const previewAmt = draft.mode === 'fixed' ? draft.amount || 0 : draft.mode === 'tiers' ? draft.tiers?.[0]?.amount || 0 : 0;

    host.innerHTML = `
      <div class="split-layout">
        <section class="panel no-print">
          <div class="panel-title">
            <span>UPI Payment Page & Standee Studio</span>
            <span class="pill pill-pos">0% Gateway Fee</span>
          </div>

          <div class="handle-strip">
            ${PAY_PAGE_TEMPLATES.map((t, idx) => `<button type="button" class="pill" data-tpl="${idx}">${esc(t.label)}</button>`).join('')}
          </div>

          <div style="display:flex;flex-direction:column;gap:9px">
            <div class="row">
              <div style="flex:1;min-width:150px">
                <label style="font-size:0.78rem;font-weight:600">Your / Business Name</label>
                <input class="input" id="pp-pn" value="${esc(draft.pn)}" placeholder="e.g. Abhi Design Studio" />
              </div>
              <div style="flex:1;min-width:150px">
                <label style="font-size:0.78rem;font-weight:600">Purpose / Subtitle</label>
                <input class="input" id="pp-sub" value="${esc(draft.subtitle)}" placeholder="Invoice / Coaching / Order" />
              </div>
            </div>

            <div>
              <div class="row" style="justify-content:space-between;margin-bottom:4px">
                <label style="font-size:0.78rem;font-weight:600">UPI ID (VPA)</label>
                <label class="pill pill-active" style="cursor:pointer;font-size:0.72rem;padding:2px 9px" title="Upload your GPay/PhonePe/Paytm QR screenshot to auto-fill">
                  Upload QR Screenshot
                  <input type="file" accept="image/*" id="pp-qr-upload" hidden />
                </label>
              </div>
              <input class="input mono" id="pp-pa" value="${esc(draft.pa)}" placeholder="yourname@oksbi" />
              <div class="handle-strip" data-el="pp-handles" style="margin-top:5px"></div>
            </div>

            <div class="row">
              <span style="font-size:0.78rem;font-weight:600;color:var(--text-secondary)">Pricing Mode:</span>
              ${(['fixed', 'tiers', 'flexible'] as const)
                .map((m) => `<button type="button" class="pill ${draft.mode === m ? 'pill-active' : ''}" data-pp-mode="${m}">${m === 'fixed' ? 'Fixed ₹' : m === 'tiers' ? 'Pricing Tiers' : 'Flexible / Tip'}</button>`)
                .join('')}
            </div>

            ${
              draft.mode === 'fixed'
                ? `<div class="row">
                    <input class="input mono" id="pp-amt" type="number" inputmode="decimal" min="0" value="${draft.amount || ''}" placeholder="₹ Amount" style="flex:1" />
                    <input class="input mono" id="pp-phone" value="${esc(draft.phone || '')}" placeholder="WhatsApp # for proof (optional)" style="flex:1" />
                  </div>`
                : `<input class="input mono" id="pp-phone" value="${esc(draft.phone || '')}" placeholder="WhatsApp # for 'I've Paid' confirmation (optional)" />`
            }

            <div class="row" style="margin-top:4px">
              <button class="btn btn-primary" id="pp-copy-url" style="flex:1">Copy Payment Page Link</button>
              <button class="btn" id="pp-share-qr">Share QR Card</button>
              <button class="btn" id="pp-print">Print Standee</button>
            </div>
          </div>
        </section>

        <!-- Live Razorpay-style Checkout Card Preview -->
        <section class="panel" style="align-items:center;text-align:center">
          <div class="pill pill-pos">Direct UPI · 0% Fee</div>
          <h2 style="margin:2px 0 0;font-size:1.3rem" data-el="pp-prev-name">${esc(draft.pn || 'Your Name / Business')}</h2>
          <div style="font-size:0.84rem;color:var(--text-secondary)" data-el="pp-prev-sub">${esc(draft.subtitle)}</div>
          <div class="mono" style="font-size:1.7rem;font-weight:700;color:var(--accent)" data-el="pp-prev-amt">
            ${draft.mode === 'tiers' ? `${draft.tiers?.length || 0} Pricing Tiers` : previewAmt > 0 ? formatMoney(previewAmt, 'INR') : 'Flexible Amount'}
          </div>
          <div class="qr-frame">
            <img data-el="pp-qr" alt="UPI QR" width="220" height="220" />
            <div class="mono" style="font-size:0.82rem;font-weight:600" data-el="pp-prev-vpa">${esc(draft.pa || 'Enter your UPI ID')}</div>
          </div>
          <div style="font-size:0.76rem;color:var(--text-muted)">Payers get GPay · PhonePe · Paytm · BHIM · "I've Paid" WhatsApp Proof</div>
        </section>
      </div>
    `;

    const paIn = host.querySelector<HTMLInputElement>('#pp-pa')!;
    const hs = host.querySelector<HTMLElement>('[data-el="pp-handles"]')!;
    hs.innerHTML = POPULAR_UPI_HANDLES.map((h) => `<button type="button" class="pill" data-h="${h}" style="font-size:0.72rem;padding:2px 8px">${h}</button>`).join('');
    hs.querySelectorAll<HTMLElement>('[data-h]').forEach((b) =>
      b.addEventListener('click', () => {
        const base = paIn.value.trim().split('@')[0] || 'name';
        paIn.value = `${base}${b.dataset.h}`;
        draft.pa = paIn.value;
        void updatePreview();
      }),
    );

    const updatePreview = async () => {
      const img = host.querySelector<HTMLImageElement>('[data-el="pp-qr"]');
      const amt = draft.mode === 'fixed' ? draft.amount || 0 : draft.mode === 'tiers' ? draft.tiers?.[0]?.amount || 0 : 0;
      if (isValidUpiId(draft.pa)) {
        const u = buildUpiUri({ pa: draft.pa, pn: draft.pn || 'Payee', am: amt > 0 ? amt : undefined, tn: draft.note || draft.subtitle });
        const dataUrl = await renderUpiQrDataUrl(u, 250);
        if (img) { img.src = dataUrl; img.style.opacity = '1'; }
      } else if (img) {
        img.removeAttribute('src');
        img.style.opacity = '0.2';
      }
      const nEl = host.querySelector('[data-el="pp-prev-name"]');
      if (nEl) nEl.textContent = draft.pn || 'Your Name / Business';
      const sEl = host.querySelector('[data-el="pp-prev-sub"]');
      if (sEl) sEl.textContent = draft.subtitle;
      const vEl = host.querySelector('[data-el="pp-prev-vpa"]');
      if (vEl) vEl.textContent = draft.pa || 'Enter your UPI ID';
      const aEl = host.querySelector('[data-el="pp-prev-amt"]');
      if (aEl) aEl.textContent = draft.mode === 'tiers' ? `${draft.tiers?.length || 0} Pricing Tiers` : amt > 0 ? formatMoney(amt, 'INR') : 'Flexible Amount';
    };
    void updatePreview();

    paIn.addEventListener('input', () => { draft.pa = extractVpaFromInput(paIn.value); void updatePreview(); });
    host.querySelector<HTMLInputElement>('#pp-qr-upload')?.addEventListener('change', async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const parsed = await decodeUpiQrFromImage(file);
      if (parsed) {
        draft.pa = parsed.pa;
        if (parsed.pn) draft.pn = parsed.pn;
        if (parsed.am && Number(parsed.am) > 0) draft.amount = Number(parsed.am);
        if (parsed.tn) draft.note = parsed.tn;
        saveMyProfile(draft.pn, draft.pa, draft.phone);
        toast(`Imported ${parsed.pn ? `${parsed.pn} · ` : ''}${parsed.pa}`);
        paint();
      } else {
        toast('No UPI QR detected in that image. Try cropping closer to the QR.');
      }
    });
    host.querySelector('#pp-pn')?.addEventListener('input', (e) => { draft.pn = (e.target as HTMLInputElement).value; void updatePreview(); });
    host.querySelector('#pp-sub')?.addEventListener('input', (e) => { draft.subtitle = (e.target as HTMLInputElement).value; void updatePreview(); });
    host.querySelector('#pp-amt')?.addEventListener('input', (e) => { draft.amount = Number((e.target as HTMLInputElement).value) || 0; void updatePreview(); });
    host.querySelector('#pp-phone')?.addEventListener('input', (e) => { draft.phone = (e.target as HTMLInputElement).value; });

    host.querySelectorAll<HTMLElement>('[data-pp-mode]').forEach((b) =>
      b.addEventListener('click', () => { draft.mode = b.dataset.ppMode as PayPageConfig['mode']; paint(); }),
    );
    host.querySelectorAll<HTMLElement>('[data-tpl]').forEach((b) =>
      b.addEventListener('click', () => {
        const tpl = PAY_PAGE_TEMPLATES[Number(b.dataset.tpl)];
        draft = { ...draft, ...tpl.cfg };
        paint();
      }),
    );

    host.querySelector('#pp-copy-url')?.addEventListener('click', () => {
      if (!isValidUpiId(draft.pa)) {
        toast('Enter a valid UPI ID (e.g. yourname@oksbi)');
        return;
      }
      saveMyProfile(draft.pn, draft.pa, draft.phone);
      const url = encodePayPageUrl(draft);
      void copyText(url, 'Razorpay-style Payment Page link copied!');
    });

    host.querySelector('#pp-share-qr')?.addEventListener('click', async () => {
      if (!isValidUpiId(draft.pa)) {
        toast('Enter a valid UPI ID first');
        return;
      }
      const amt = draft.mode === 'fixed' ? draft.amount || 0 : 0;
      const uri = buildUpiUri({ pa: draft.pa, pn: draft.pn || 'Payee', am: amt > 0 ? amt : undefined, tn: draft.subtitle });
      const blob = await renderBrandedQrCardBlob({
        title: draft.subtitle,
        subtitle: draft.pn || 'Payee',
        amountLabel: amt > 0 ? formatMoney(amt, 'INR') : 'Scan & Pay',
        vpa: draft.pa,
        uri,
      });
      const r = await shareQrCard(blob, 'settl-standee-qr.png', `Pay ${draft.pn}`);
      toast(r === 'shared' ? 'Shared QR Card' : 'Downloaded QR Card PNG');
    });

    host.querySelector('#pp-print')?.addEventListener('click', () => window.print());
  };

  paint();
}
