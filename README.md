# Aj Keya Pakay

**Dinner, decided.** Aj Keya Pakay is a local-first dinner recommendation and weekly planning app for Pakistani households. It helps a household choose a dish or complete dinner, keep track of what it likes, and plan the week without needing an account or sending household data to a server.

This version is a static, browser-based Progressive Web App (PWA). The interface and catalogue are delivered as static files; household preferences, favourites, plans, and cooking history are stored locally in the browser.

## At a glance

- Browse a catalogue of Pakistani and South Asian dishes, desserts, and curated dinner combinations.
- Get a dinner suggestion using household preferences and filters.
- Save favourites and exclude dishes the household does not want recommended.
- Preview a seven-day dinner plan, then edit it day by day.
- Optionally add a dessert to a planned dinner.
- Export and restore household data as a JSON backup.
- Install the app on supported devices and use its cached app shell for offline navigation after the first successful load.
- Use the app in English or Hinglish (Roman Urdu); the layout remains left-to-right.

## App sections

### Tonight

Get a recommendation for either a single dish or a complete dinner. Quick filters cover common choices such as vegetarian food, dish category, and meals with a listed cooking time under 45 minutes. More filters are available when you want to narrow the results further.

Recommendations take household preferences into account, including dietary restrictions, preferred cuisines and categories, cooking-time range, effort, spice preference, and dishes permanently excluded by the household. Dietary restrictions and excluded dishes are treated as constraints, not preferences that the recommendation flow can ignore. You can ask for another idea, save a suggestion, say “not tonight,” or choose it for tonight.

The **Surprise Me** flow gathers a few choices such as occasion, dietary preference, and how many ideas to show, then presents a set of matching suggestions.

### Explore

Search the dish catalogue by name, alias, cuisine, or category. Search supports English, Urdu-script names where provided, and Roman Urdu/Hinglish terms. Browse by category and use the additional filters for cuisine, region, dietary type, occasion, cooking time, effort, spice, and favourites.

Dish details can be used to choose a dish for tonight, add it to a planner date, save it, or exclude it from future recommendations. Cooking-time information is not available for every dish; unknown values are left unset rather than guessed.

### Meals

Browse curated complete-dinner combinations. Each combination references a canonical main dish and compatible accompaniments from the catalogue rather than duplicating dish records. Where the app offers component replacement, you can choose a different catalogue dish for that part of the combination.

Choose a combination for tonight, add it to the planner, or save it as a favourite.

### Meetha

Browse and search Pakistani and South Asian desserts, filter the collection, save favourites, or ask for a dessert suggestion. Desserts are optional: they can be attached to a planned dinner without changing the main dish.

### Planner

View and manage a seven-day dinner plan. Generate a preview before applying suggestions, leave days open, select a dish or complete dinner for an individual date, and optionally attach a dessert.

The planner supports locking a day, marking a dinner as cooked or skipped, and moving, copying, or swapping planned dinners. Manual and locked entries are preserved during ordinary generation; the app asks for an explicit preview and confirmation before replacing eligible existing plans. Marking a dinner as cooked records it in cooking history.

### Settings

Settings let each household configure:

- Dietary restriction and preferred cuisines or categories.
- Default recommendation type: a single dish or a complete dinner.
- Preferred cooking-time range, effort, and spice level.
- Appearance: follow the device setting, light, or dark.
- Interface language: English or Hinglish (Roman Urdu).
- Household timezone for planner dates.

Settings also provide access to saved favourites, disliked dishes, recent cooking history, JSON export/import, history clearing, and a full household-data reset.

## Household data and privacy

Household data is stored in the browser's IndexedDB database on the current device and browser profile. An earlier prototype's recognized localStorage data is migrated when applicable. The app does not provide accounts, a backend API, analytics, cloud sync, or cross-device synchronization.

Data stored locally includes household preferences, favourites, plan entries, cooking history, feedback, and app metadata. Choosing or planning a meal is separate from marking it as cooked.

Use **Settings → Export household data** to download a JSON backup before changing devices, clearing site data, or uninstalling the app. Importing a backup validates its supported schema and records before replacing the current household data. Keep the downloaded backup somewhere safe: Aj Keya Pakay does not upload or recover it for you.

Clearing browser/site data, using a different browser profile or device, or changing the deployed website's origin can make existing local data unavailable. A deployment update at the same origin does not itself provide a way to sync that data elsewhere.

## Product scope and catalogue notes

Aj Keya Pakay is a dinner decision and planning companion, not a cooking or nutrition service. This version does not include recipes, ingredient quantities, pantry inventory, shopping lists, nutrition information, family accounts, voting, or cloud services. Accompaniments in a meal combination are catalogue references, not cooking instructions.

The canonical catalogue is [`src/data/catalogue.json`](./src/data/catalogue.json). Dish, dessert, and combination records use stable IDs; combinations refer to the relevant dish IDs. Cooking times are estimates when explicitly provided, and unknown time or effort values are not fabricated.

Local WebP photos live in `public/images/dishes/`, `public/images/meetha/`, and `public/images/meals/`; optional editorial scenes are in `public/images/scenes/`. Dish, dessert, and dinner images are matched by catalogue ID and filename. If a photo cannot load, its tile shows a localized “Photo unavailable” label while keeping the dish usable. Images are served locally, not requested from a remote image service, and are cached on demand for subsequent offline use. Only publish photos that you created or have permission to use. The [image asset guide](./docs/IMAGE-ASSETS.md) lists the expected filenames and paths.

## Progressive Web App and accessibility

The app includes a web manifest and a generated service worker. On supported browsers, it can be installed from the browser. The service worker precaches the app shell, supports offline navigation after the app has been loaded successfully, and caches images when they are first requested. It can notify the user when an update is ready. Offline availability depends on what has already been cached; the app needs a network connection for the initial visit and for downloading a new release.

The interface uses semantic controls, keyboard-operable dialogs, visible focus indicators, and live status messages. Layouts adapt to different screen sizes and include reduced-motion, high-contrast, and forced-colours support. These are implementation goals and features, not a claim of formal accessibility certification.

## Technology

- Vanilla JavaScript using ES modules.
- [Vite](https://vite.dev/) for local development and production builds.
- [Dexie](https://dexie.org/) for IndexedDB persistence.
- `vite-plugin-pwa` for the manifest, service worker, and precaching.
- [Vitest](https://vitest.dev/) for unit tests.
- [Playwright](https://playwright.dev/) for end-to-end browser tests.
- ESLint for linting.

## Requirements

- Node.js 20 or newer.
- npm.
- Chromium for the Playwright end-to-end tests (installed separately).

## Run locally

From the app's project directory:

```bash
npm install
npm run dev
```

Open the local address printed by Vite, normally `http://localhost:5173`. The development server enables hot reload as you edit the source.

To build and preview the production version locally:

```bash
npm run build
npm run preview
```

The production files are written to `dist/`.

## Checks and tests

Run linting, unit tests, and a production build:

```bash
npm run lint
npm run test
npm run build
```

Run the end-to-end suite with Playwright:

```bash
npx playwright install chromium
npm run test:e2e
```

The end-to-end tests exercise the production build and cover navigation, image loading and missing-photo fallbacks, saved-favourite persistence, the distinction between choosing a dinner and cooking it, cooking history, Surprise Me, planner operations, and offline reload behavior. Browser installation is required once per machine where the tests will run.

See the [testing guide](./docs/TESTING.md) for coverage details and manual release checks.

## Build and deployment

This is a static site: it does not require server-side functions, a database service, secrets, or environment variables to build. Use Node.js 20 or newer, run `npm run build`, and publish the resulting `dist/` directory over HTTPS.

### Cloudflare Pages

The current [deployment guide](./docs/DEPLOYMENT.md) documents Cloudflare Pages. The standard build command is `npm run build`, and the build output directory is `dist`.

### GitHub Pages

GitHub Pages can host this app for free from a public repository. This repository includes a GitHub Actions workflow for publishing the `main` branch. The workflow builds with the `/aj-keya-pakay/` base path used by `https://hamzaskr.github.io/aj-keya-pakay/`; the same path is applied to the generated manifest and service-worker fallback.

To enable deployment, push the repository to GitHub, then open **Settings → Pages** and set the build and deployment source to **GitHub Actions**. Each push to `main` (and each manual workflow run) builds and publishes the app. For local builds or a different hosting path, set `VITE_BASE_PATH` to the required base path; it defaults to `/`.

After deploying to any host, verify the production URL, installation, offline behavior, and service-worker update prompt. Keep the public site on the same origin between releases if users should continue using the same browser-stored household data.

## Project layout

```text
index.html                 HTML entry point and document metadata
public/                    Static icon, web manifest, and local font license
src/
  main.js                  App startup, routing, state orchestration, actions
  styles.css               Global styles and responsive app layout
  data/                    Canonical catalogue and catalogue loader
  database/                IndexedDB persistence, migration, import/export
  domain/                  Search, dates, recommendations, weekly generation
  localization/            English and Hinglish interface strings
  ui/                      Screens, reusable components, and icons
docs/                      Architecture, data, testing, deployment, asset guides
tests/e2e/                 Playwright end-to-end tests
```

## Project guides

- [Architecture](./docs/ARCHITECTURE.md)
- [Data schema and backup format](./docs/DATA-SCHEMA.md)
- [Testing and release checks](./docs/TESTING.md)
- [Cloudflare Pages deployment](./docs/DEPLOYMENT.md)
- [Image asset guide](./docs/IMAGE-ASSETS.md)
