# Cloudflare Pages deployment

This application is a static Vite build; no backend, secrets, environment variables, or database service are required.

## Cloudflare Pages

1. Connect the repository/project in Cloudflare Pages.
2. Set the project root to `.` when the repository root contains this app. If deploying from a monorepo, set it to the app's directory.
3. Use `npm run build` as the build command.
4. Set the build output directory to `dist`.
5. Select Node.js 20 or newer for the build environment.
6. Deploy and verify the site root, manifest, and generated service worker over HTTPS.

The generated service worker precaches local HTML, JavaScript, CSS, SVG, web-manifest, and WOFF2 font assets. Local WebP images in `public/images/` are cached on demand as users view them, rather than all being downloaded on the first visit. Do not configure a CDN rule that serves a stale service worker indefinitely; allow the browser to revalidate `/sw.js` so the in-app update prompt can work. No external fonts or image services are required.

## GitHub Pages

The repository includes `.github/workflows/pages.yml`, which builds the app and deploys it to GitHub Pages when changes are pushed to `main`. To enable it:

1. Push the repository to GitHub.
2. Open **Settings → Pages** and choose **GitHub Actions** as the deployment source.
3. Wait for the `Deploy to GitHub Pages` workflow to finish. The project site will be available at `https://hamzaskr.github.io/aj-keya-pakay/`.

The workflow sets `VITE_BASE_PATH=/aj-keya-pakay/` so bundled assets, the PWA manifest, and the service worker use the repository's project-site path. For a different deployment path, update that workflow variable to the new base path. Local builds default to `/`.

## Before a public release

- Add appropriately licensed, locally hosted food photography and an asset attribution manifest if photography is included.
- Review the colloquial Hinglish (Roman Urdu) copy with local speakers before public launch, especially household-specific wording and food-name transliterations.
- Verify the final deployment URL, installability, offline behavior, browser support, accessibility, and Cloudflare cache behavior.
- Review the full npm audit report. Production dependencies currently have no reported advisories; the development dependency tree may report moderate build-tool advisories.
- Configure a custom domain and any project-specific headers only after validating the final deployment paths and service-worker scope.

