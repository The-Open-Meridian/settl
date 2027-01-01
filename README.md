# Settl: Split Bills & Settle via UPI

By **The Open Meridian**. Free, zero-login, zero-ads group bill and trip splitter with multi-app UPI settle-up and instant QR pay-links.

**Live App:** https://the-open-meridian.github.io/settl/

## Features
- **Zero Login & Unlimited Splits:** Works 100% locally in your browser with compressed shareable trip URLs (`#s=...`).
- **4 Split Modes:** Equal (1-tap include/exclude), Exact ₹, Shares/Weights, and Itemized Restaurant Receipts with proportional GST/tip and discount.
- **Minimum-Transfer Settle-Up:** Collapses messy multi-day trips into the fewest possible transfers.
- **Multi-App UPI Integration:** Platform-aware launchers for GPay, PhonePe, Paytm, BHIM, CRED, and OS UPI chooser, plus pre-filled scannable QR codes, branded PNG QR cards for gallery scan/WhatsApp share, NPCI ₹2,000 gallery-cap guidance, and 1-tap UPI handle chips.
- **WhatsApp Nudges & Insights:** Individual 1-tap WhatsApp reminders, "Viewing As" personalization, category spend breakdown bars, and 1-click CSV export.
- **UPI QR & Pay-Link Studio:** Create permanent zero-fee UPI pay-links, QR PNGs, and printable counter standees.

## Development
```bash
npm install
npm run dev      # Dev server
npm test         # Vitest unit tests
npm run build    # Typecheck, build, sitemap & bundle budget check
npm run test:e2e # Playwright E2E verification
```
