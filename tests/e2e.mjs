// Playwright E2E + Desktop/Mobile visual verification for Settl v3 (Instant Split, Trip Tab, Pay Page).
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import QRCode from 'qrcode';

const PORT = 4181;
const URL = `http://127.0.0.1:${PORT}/`;
const SHOT_DIR = 'C:/Users/vsabh/.gemini/antigravity/brain/1e29a448-93e9-4669-ad7c-0c9199f571ad/scratch/settl-shots';
mkdirSync(SHOT_DIR, { recursive: true });

function assert(cond, msg) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

async function waitForServer(url) {
  const t0 = Date.now();
  while (Date.now() - t0 < 10000) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Server timeout');
}

async function launchBrowser() {
  for (const channel of ['chrome', 'msedge']) {
    try { return await chromium.launch({ channel, headless: true }); } catch {}
  }
  return chromium.launch({ headless: true });
}

async function main() {
  const srv = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'preview', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], {
    stdio: 'pipe',
    shell: process.platform === 'win32',
  });
  const errors = [];
  let browser;
  try {
    await waitForServer(URL);
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 } });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });

    await page.goto(URL, { waitUntil: 'networkidle' });

    // 1. 2-Tap Instant Split + Real UPI QR Screenshot Upload Decoding (zero typing!)
    await page.waitForSelector('#inst-amt');
    await page.fill('#inst-amt', '1600');
    await page.click('[data-ppl="4"]');
    const sampleQrBuf = await QRCode.toBuffer('upi://pay?pa=abhi@oksbi&pn=Abhi%20Dev&cu=INR', { width: 320, margin: 3 });
    await page.locator('#inst-qr-upload').setInputFiles({ name: 'my-gpay-qr.png', mimeType: 'image/png', buffer: sampleQrBuf });
    await page.waitForFunction(() => document.querySelector('[data-el="inst-qr"]')?.getAttribute('src')?.startsWith('data:image/png'));
    const bodyText = await page.locator('body').textContent();
    assert(bodyText?.includes('abhi@oksbi'), 'Expected uploaded UPI QR screenshot to auto-fill abhi@oksbi');
    await page.screenshot({ path: `${SHOT_DIR}/01-instant-split-light.png` });

    // 2. Promote Instant Split -> Trip Tab & test 1-line natural expense parser!
    await page.click('[data-action="save-trip"]');
    await page.waitForSelector('#omni-exp-in');
    await page.fill('#omni-exp-in', 'cab 400');
    await page.click('#omni-exp-form button[type="submit"]');
    await page.waitForSelector('[data-pay-upi]');

    // 3. Razorpay-Style Payment Page Builder (Dark Mode)
    await page.click('[data-action="theme"]');
    await page.click('[data-tab="paylink"]');
    await page.waitForFunction(() => document.querySelector('[data-el="pp-qr"]')?.getAttribute('src')?.startsWith('data:image/png'));
    await page.screenshot({ path: `${SHOT_DIR}/02-paypage-dark.png` });

    // 4. Mobile Viewport (390x844) Instant Split Light
    await page.click('[data-tab="instant"]');
    await page.click('[data-action="theme"]');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    assert(!overflow, 'Horizontal overflow on 390px mobile viewport');
    await page.screenshot({ path: `${SHOT_DIR}/03-mobile-instant-light.png` });

    assert(errors.length === 0, `Errors:\n${errors.join('\n')}`);
    console.log('ALL SETTL V3 PLAYWRIGHT E2E CHECKS PASSED (0 errors, 3 screenshots).');
  } finally {
    if (browser) await browser.close();
    srv.kill();
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
