# Testing

## Commands

```bash
npm run lint
npm run test
npm run build
npx playwright install chromium
npm run test:e2e
```

Vitest covers date utilities, Unicode/alias search, catalogue references, mandatory recommendation filters, deterministic selection, time-range behavior, household dietary constraints, disliked mains, and weekly plan preservation/uniqueness.

Playwright runs against a production build served by `vite preview`. It covers primary navigation, image loading and missing-photo fallbacks, IndexedDB favourite persistence, the distinction between choosing and cooking a dinner, cooking history, Surprise Me count selection and uniqueness, moving a dinner into an open evening, and offline reload after service-worker activation.

Playwright downloads its browser separately from npm packages. If Chromium is not installed on a new machine, run `npx playwright install chromium`.

## Manual release checks

- Check light/dark appearance and Hinglish (Roman Urdu) text without RTL layout changes on a narrow phone, tablet, and desktop.
- Keyboard through every dialog and confirm Escape/cancel restores focus.
- Test browser storage denial/quota errors and backup restore with malformed files.
- Install the PWA on supported browsers and verify update behavior.
- Confirm generated Cloudflare Pages output serves `index.html`, `manifest.webmanifest`, and `sw.js` at the site root.
- Review WCAG 2.2 AA contrast and screen-reader behavior with current assistive technology before claiming conformance.

Automated tests do not replace these manual accessibility and device checks.

