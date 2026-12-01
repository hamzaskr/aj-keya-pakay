# Architecture

## Runtime shape

Aj Keya Pakay is a static Vanilla JavaScript application built by Vite. Hash routes keep navigation client-side and refresh-safe. The five primary routes are Tonight, Explore, Meals, Meetha, and Planner; Settings is an auxiliary route.

```text
index.html
  -> src/main.js (routing, orchestration, dialogs, user actions)
      -> src/ui/screens.js + src/ui/components.js
      -> src/domain/* (search, dates, recommendations, weekly generation)
      -> src/database/db.js (Dexie repositories, migration, backups)
      -> src/data/catalogue.js -> src/data/catalogue.json
      -> src/localization/strings.js
  -> vite-plugin-pwa (manifest, precache, service worker)
```

UI modules render markup and emit `data-action` events. `main.js` owns the current view state and delegates durable operations to `db.js`. Recommendation and planner rules are pure JavaScript modules so they can be tested without a browser. Static catalogue records are separate from mutable household data.

## Persistence and privacy

Dexie stores household preferences, favourites, plan entries, cooking history, feedback, and migration metadata in IndexedDB. A one-time migration imports recognized keys from the earlier localStorage prototype. The current schema is version 2; upgrades preserve existing records.

All data remains on the device. There is no server, user account, analytics, external API, or cross-device synchronization. A JSON export is the user's portable backup. Restore validates every record and replaces household data transactionally.

## Recommendation behavior

`recommendation.js` applies active-catalogue, mode, dietary, disliked-item, occasion, time, and user-filter constraints before ranking. Household dietary restrictions are combined with flow-level restrictions; they cannot be silently relaxed. Ranked candidates receive preference/history/variety scores, and the shortlist selection accepts an injectable random source.

`weekly-generator.js` reuses that engine, avoids duplicate mains, fills eligible open days, and preserves locked or manual entries unless the user previews and confirms replacement.

## Product boundaries

Recipes, ingredients, pantry inventory, shopping lists, nutrition, accounts, voting, and cloud sync are deliberately out of scope. Meal-combination accompaniments are catalogue references, not ingredient quantities or cooking instructions.

