// Playwright E2E + Desktop/Mobile visual verification for Settl.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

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
    // 1. Clean onboarding (zero dummy data!)
    await page.waitForSelector('#ob-form');
    await page.fill('#ob-name', 'Friday Dinner');
    await page.fill('#ob-people', 'Abhi, Rahul, Priya');
    await page.fill('#ob-upi', 'abhi@oksbi');
    await page.click('#ob-form button[type="submit"]');
    await page.waitForSelector('.hero-summary');

    // Add real expense
    await page.fill('#exp-form [name="title"]', 'Pizza & Drinks');
    await page.fill('#exp-form [name="amount"]', '1500');
    await page.click('#exp-form button[type="submit"]');
    await page.waitForSelector('[data-pay-upi]');
    await page.screenshot({ path: `${SHOT_DIR}/01-split-light.png` });

    // Open UPI QR pay modal
    await page.locator('[data-pay-upi]').first().click();
    await page.waitForSelector('[data-el="modal-qr"]');
    await page.waitForFunction(() => document.querySelector('[data-el="modal-qr"]')?.getAttribute('src')?.startsWith('data:image/png'));
    await page.screenshot({ path: `${SHOT_DIR}/02-upi-modal-light.png` });
    await page.click('[data-close-modal]');

    // Switch to UPI QR & Pay-Link Studio in Dark mode (remembered abhi@oksbi!)
    await page.click('[data-action="theme"]');
    await page.click('[data-tab="paylink"]');
    await page.waitForFunction(() => document.querySelector('[data-el="qp-img"]')?.getAttribute('src')?.startsWith('data:image/png'));
    await page.screenshot({ path: `${SHOT_DIR}/03-paylink-dark.png` });

    // Mobile viewport check
    await page.click('[data-tab="split"]');
    await page.click('[data-action="theme"]');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
    assert(!overflow, 'Horizontal overflow on 390px mobile viewport');
    await page.screenshot({ path: `${SHOT_DIR}/04-mobile-light.png` });

    assert(errors.length === 0, `Errors:\n${errors.join('\n')}`);
    console.log('ALL SETTL PLAYWRIGHT E2E CHECKS PASSED (0 errors, 4 screenshots).');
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
