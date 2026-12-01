# Data schema

## IndexedDB

Database name: `aj-keya-pakay`, managed by Dexie in `src/database/db.js`.

| Store | Key and indexes | Purpose |
| --- | --- | --- |
| `preferences` | `id` | One household settings record (`id: "household"`). |
| `favourites` | `key`, `type`, `itemId`, `createdAt` | Saved dish, dessert, and combination IDs. `key` is `type:itemId`. |
| `plans` | `date`, `weekStart`, `updatedAt` | At most one dinner per date, with optional dessert and status. |
| `history` | `id`, `date`, `itemId`, `kind`, `status`, `[date+itemId]` | Actual cooked events, separate from planned/accepted dinners. |
| `feedback` | `key`, `date`, `itemId`, `type` | Date-scoped “not tonight” or accepted feedback. |
| `metadata` | `key` | Migration completion marker and database metadata. |

Schema version 2 converts legacy numeric time preferences to explicit ranges. Plan entries use date-only `YYYY-MM-DD` keys and Monday-based week boundaries. All dates are calendar values, not UTC timestamps.

## Static catalogue

`src/data/catalogue.json` is immutable application content. Dishes have canonical IDs, aliases, cuisine/region/category metadata, dietary tags, occasional tags, optional time/effort/spice values, and an active flag. `timeSource` is `estimate` or `null`; unknown values are not fabricated. Desserts and curated combinations use their own canonical records. A combination's `mainDishId` and `components[].dishId` reference canonical dish IDs.

## Backup format

Exported JSON uses `schemaVersion: 1` and contains `exportedAt`, `catalogueVersion`, `preferences`, `favourites`, `plans`, `history`, and `feedback`. Restore accepts only recognized schema versions, IDs, dates, enum values, and record relationships. Validation completes before a single IndexedDB transaction replaces the household data.

The export is intended for restore into a compatible catalogue version. Keep a separate copy of the file; the app does not upload it.

