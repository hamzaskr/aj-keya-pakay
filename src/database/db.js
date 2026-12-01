import Dexie from 'dexie';
import { catalogue } from '../data/catalogue.js';
import { startOfWeek, toDateKey } from '../domain/date-utils.js';

const database = new Dexie('aj-keya-pakay');
database.version(1).stores({
  preferences: '&id',
  favourites: '&key, type, itemId, createdAt',
  plans: '&date, weekStart, updatedAt',
  history: '&id, date, itemId, kind, status, [date+itemId]',
  feedback: '&key, date, itemId, type',
  metadata: '&key'
});
database.version(2).stores({
  preferences: '&id',
  favourites: '&key, type, itemId, createdAt',
  plans: '&date, weekStart, updatedAt',
  history: '&id, date, itemId, kind, status, [date+itemId]',
  feedback: '&key, date, itemId, type',
  metadata: '&key'
}).upgrade(async (transaction) => {
  const preferences = await transaction.table('preferences').get('household');
  const legacyTimeRanges = { 30: 'under30', 45: '30-45', 60: '45-60', 999: 'over60' };
  if (preferences && typeof preferences.timePreference === 'number') {
    preferences.timePreference = legacyTimeRanges[preferences.timePreference] || null;
    await transaction.table('preferences').put(preferences);
  }
});
database.version(3).stores({
  preferences: '&id',
  favourites: '&key, type, itemId, createdAt',
  plans: '&date, weekStart, updatedAt',
  history: '&id, date, itemId, kind, status, [date+itemId]',
  feedback: '&key, date, itemId, type',
  metadata: '&key'
}).upgrade(async (transaction) => {
  const preferences = await transaction.table('preferences').get('household');
  if (preferences?.language === 'ur') {
    preferences.language = 'ur-Latn';
    await transaction.table('preferences').put(preferences);
  }
});

export const DEFAULT_PREFERENCES = Object.freeze({
  id: 'household',
  preferredCuisines: [],
  preferredCategories: [],
  dislikedDishIds: [],
  dietaryRestrictions: [],
  timePreference: null,
  effortPreference: null,
  spicePreference: null,
  recommendationMode: 'dish',
  language: 'en',
  theme: 'system',
  timezone: 'Asia/Karachi'
});

const uuid = () => globalThis.crypto?.randomUUID?.() ||
  `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const readLegacy = (key) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn(`Could not migrate legacy ${key} data.`, error);
    return null;
  }
};

const toLegacyPlan = (date, value) => {
  if (!value || typeof value !== 'object' || !value.id) return null;
  return {
    date,
    weekStart: date,
    kind: value.kind === 'combo' ? 'combo' : 'dish',
    itemId: value.id,
    dessertId: value.dessert || null,
    locked: Boolean(value.locked),
    manual: Boolean(value.manual),
    status: ['planned', 'cooked', 'skipped'].includes(value.status) ? value.status : 'planned',
    source: 'prototype-migration',
    updatedAt: new Date().toISOString()
  };
};

const migrateLegacyStorage = async () => {
  const marker = await database.metadata.get('legacy-local-storage-migration');
  if (marker) return;

  const validDishIds = new Set(catalogue.dishes.map((item) => item.id));
  const validDessertIds = new Set(catalogue.desserts.map((item) => item.id));
  const validCombinationIds = new Set(catalogue.combinations.map((item) => item.id));
  const legacyFavourites = readLegacy('ajkp-saved');
  const legacyPlans = readLegacy('ajkp-plan');
  const legacyHistory = readLegacy('ajkp-history');
  const now = new Date().toISOString();

  await database.transaction('rw', database.favourites, database.plans, database.history, database.metadata, async () => {
    if (Array.isArray(legacyFavourites)) {
      for (const id of legacyFavourites) {
        if (typeof id !== 'string' || id.startsWith('dislike:')) continue;
        const type = validDishIds.has(id) ? 'dish' : validDessertIds.has(id) ? 'dessert' :
          validCombinationIds.has(id) ? 'combo' : null;
        if (type) await database.favourites.put({ key: `${type}:${id}`, type, itemId: id, createdAt: now });
      }
    }

    if (legacyPlans && typeof legacyPlans === 'object' && !Array.isArray(legacyPlans)) {
      for (const [date, value] of Object.entries(legacyPlans)) {
        try {
          if (toDateKey(new Date(`${date}T12:00:00`)) !== date) continue;
        } catch {
          continue;
        }
        const entry = toLegacyPlan(date, value);
        const exists = entry && (entry.kind === 'combo' ? validCombinationIds.has(entry.itemId) :
          validDishIds.has(entry.itemId));
        if (exists && (!entry.dessertId || validDessertIds.has(entry.dessertId))) {
          await database.plans.put(entry);
        }
      }
    }

    if (Array.isArray(legacyHistory)) {
      for (const [index, event] of legacyHistory.entries()) {
        if (!event || typeof event !== 'object' || typeof event.date !== 'string' || typeof event.id !== 'string') continue;
        const kind = event.kind === 'combo' ? 'combo' : 'dish';
        const exists = kind === 'combo' ? validCombinationIds.has(event.id) : validDishIds.has(event.id);
        if (!exists) continue;
        await database.history.put({
          id: `prototype-${index}-${event.date}-${event.id}`,
          date: event.date,
          itemId: event.id,
          kind,
          dessertId: null,
          status: 'cooked',
          source: 'prototype-migration',
          timestamp: now
        });
      }
    }
    await database.metadata.put({ key: 'legacy-local-storage-migration', completedAt: now });
  });
};

export const initializeDatabase = async () => {
  await database.open();
  await migrateLegacyStorage();
  const preferences = await database.preferences.get('household');
  if (!preferences) await database.preferences.put({ ...DEFAULT_PREFERENCES });
  return database;
};

export const loadHouseholdData = async () => {
  const [preferences, favourites, plans, history, feedback] = await Promise.all([
    database.preferences.get('household'),
    database.favourites.toArray(),
    database.plans.toArray(),
    database.history.toArray(),
    database.feedback.toArray()
  ]);
  const savedPreferences = { ...DEFAULT_PREFERENCES, ...(preferences || {}) };
  return {
    preferences: {
      ...savedPreferences,
      language: savedPreferences.language === 'ur' ? 'ur-Latn' : savedPreferences.language
    },
    favourites,
    plans: Object.fromEntries(plans.map((entry) => [entry.date, entry])),
    history,
    feedback
  };
};

export const savePreferences = async (value) => {
  if (!value || typeof value !== 'object') throw new TypeError('Preferences must be an object.');
  if (!Array.isArray(value.dietaryRestrictions) ||
      value.dietaryRestrictions.some((item) => !['vegetarian', 'non-vegetarian'].includes(item)) ||
      new Set(value.dietaryRestrictions).size > 1) {
    throw new TypeError('Choose no more than one dietary restriction.');
  }
  if (value.timePreference != null &&
      !['under30', '30-45', '45-60', 'over60'].includes(value.timePreference)) {
    throw new TypeError('The selected cooking-time preference is not supported.');
  }
  if (!['dish', 'combo'].includes(value.recommendationMode || 'dish')) {
    throw new TypeError('The recommendation mode is not supported.');
  }
  if (!['system', 'light', 'dark'].includes(value.theme || 'system')) {
    throw new TypeError('The selected appearance is not supported.');
  }
  if (!['en', 'ur-Latn', 'ur'].includes(value.language || 'en')) {
    throw new TypeError('The selected language is not supported.');
  }
  await database.preferences.put({
    ...DEFAULT_PREFERENCES,
    ...value,
    language: value.language === 'ur' ? 'ur-Latn' : value.language || 'en',
    id: 'household'
  });
};

export const toggleFavourite = async (type, itemId) => {
  const key = `${type}:${itemId}`;
  const existing = await database.favourites.get(key);
  if (existing) {
    await database.favourites.delete(key);
    return false;
  }
  await database.favourites.put({ key, type, itemId, createdAt: new Date().toISOString() });
  return true;
};

export const savePlanEntry = async (entry) => {
  if (!entry?.date || !entry?.itemId || !['dish', 'combo'].includes(entry.kind)) {
    throw new TypeError('A plan entry requires a date, item, and valid selection type.');
  }
  const previous = await database.plans.get(entry.date);
  await database.plans.put({
    date: entry.date,
    weekStart: entry.weekStart || entry.date,
    kind: entry.kind,
    itemId: entry.itemId,
    dessertId: entry.dessertId || null,
    locked: Boolean(entry.locked),
    manual: entry.manual !== false,
    status: ['planned', 'cooked', 'skipped'].includes(entry.status) ? entry.status : 'planned',
    source: entry.source || 'user',
    componentOverrides: entry.componentOverrides || {},
    createdAt: previous?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });
};

export const removePlanEntry = (date) => database.plans.delete(date);

export const movePlanEntry = async (fromDate, toDate, action = 'move', replaceTarget = false) => {
  if (!['move', 'copy', 'swap'].includes(action)) throw new TypeError('Unsupported plan move action.');
  if (fromDate === toDate) throw new RangeError('Choose a different destination day.');
  await database.transaction('rw', database.plans, async () => {
    const source = await database.plans.get(fromDate);
    if (!source) throw new RangeError('There is no planned dinner to move.');
    const target = await database.plans.get(toDate);
    if (action === 'swap' && !target) throw new RangeError('Choose a day with a planned dinner to swap.');
    if (target && action !== 'swap' && !replaceTarget) {
      throw new RangeError('The destination already has a planned dinner.');
    }
    if (action === 'swap') {
      await database.plans.put({
        ...target, date: fromDate,
        weekStart: toDateKey(startOfWeek(new Date(`${fromDate}T12:00:00`))),
        updatedAt: new Date().toISOString()
      });
    }
    await database.plans.put({
      ...source,
      date: toDate,
      weekStart: toDateKey(startOfWeek(new Date(`${toDate}T12:00:00`))),
      locked: action === 'copy' ? false : source.locked,
      manual: true,
      status: action === 'copy' ? 'planned' : source.status,
      updatedAt: new Date().toISOString()
    });
    if (action === 'move') await database.plans.delete(fromDate);
  });
};

export const markPlanCooked = async (date) => {
  await database.transaction('rw', database.plans, database.history, async () => {
    const entry = await database.plans.get(date);
    if (!entry) throw new RangeError('There is no planned dinner for this date.');
    const existing = await database.history.where('[date+itemId]').equals([date, entry.itemId]).first();
    if (!existing) {
      await database.history.add({
        id: uuid(),
        date,
        itemId: entry.itemId,
        kind: entry.kind,
        dessertId: entry.dessertId || null,
        status: 'cooked',
        source: 'planner',
        timestamp: new Date().toISOString()
      });
    }
    await database.plans.put({ ...entry, status: 'cooked', updatedAt: new Date().toISOString() });
  });
};

export const markPlanSkipped = async (date) => {
  const entry = await database.plans.get(date);
  if (!entry) throw new RangeError('There is no planned dinner for this date.');
  await database.plans.put({ ...entry, status: 'skipped', updatedAt: new Date().toISOString() });
};

export const saveFeedback = async ({ date, itemId, type }) => {
  if (!date || !itemId || !['not-tonight', 'accepted'].includes(type)) {
    throw new TypeError('Feedback requires a date, item, and supported feedback type.');
  }
  const key = `${date}:${itemId}:${type}`;
  await database.feedback.put({ key, date, itemId, type, timestamp: new Date().toISOString() });
};

export const savePlanWeek = async (entries, datesToDelete = []) => {
  await database.transaction('rw', database.plans, async () => {
    if (datesToDelete.length) await database.plans.bulkDelete(datesToDelete);
    await database.plans.bulkPut(entries);
  });
};

export const clearHouseholdData = async () => {
  await database.transaction('rw', database.favourites, database.plans, database.history,
    database.feedback, database.preferences, async () => {
      await Promise.all([
        database.favourites.clear(),
        database.plans.clear(),
        database.history.clear(),
        database.feedback.clear(),
        database.preferences.put({ ...DEFAULT_PREFERENCES })
      ]);
    });
};

export const clearCookingHistory = () => database.history.clear();

export const getDataSnapshot = async () => {
  const data = await loadHouseholdData();
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    catalogueVersion: '1.0.0',
    preferences: data.preferences,
    favourites: data.favourites,
    plans: Object.values(data.plans),
    history: data.history,
    feedback: data.feedback
  };
};

export const validateImport = (input) => {
  const errors = [];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return ['The file must contain a JSON object.'];
  if (input.schemaVersion !== 1) errors.push('This export schema version is not supported.');
  if (!input.preferences || typeof input.preferences !== 'object' || Array.isArray(input.preferences)) {
    errors.push('Household preferences are missing or invalid.');
  }
  for (const field of ['favourites', 'plans', 'history', 'feedback']) {
    if (!Array.isArray(input[field])) errors.push(`${field} must be a list.`);
  }
  if (errors.length) return errors;

  const dishIds = new Set(catalogue.dishes.map((item) => item.id));
  const dessertIds = new Set(catalogue.desserts.map((item) => item.id));
  const comboIds = new Set(catalogue.combinations.map((item) => item.id));
  const validDate = (date) => {
    try { return toDateKey(new Date(`${date}T12:00:00`)) === date; } catch { return false; }
  };
  for (const favourite of input.favourites) {
    const valid = favourite?.type === 'dish' ? dishIds.has(favourite.itemId) :
      favourite?.type === 'dessert' ? dessertIds.has(favourite.itemId) :
      favourite?.type === 'combo' ? comboIds.has(favourite.itemId) : false;
    if (!valid || favourite.key !== `${favourite.type}:${favourite.itemId}`) {
      errors.push(`Favourite reference is invalid: ${String(favourite?.itemId || '')}`);
    }
  }
  for (const plan of input.plans) {
    const validItem = plan?.kind === 'dish' ? dishIds.has(plan.itemId) :
      plan?.kind === 'combo' ? comboIds.has(plan.itemId) : false;
    if (!validDate(plan?.date) || !validItem || (plan.dessertId && !dessertIds.has(plan.dessertId)) ||
        typeof plan.locked !== 'boolean' || !['planned', 'cooked', 'skipped'].includes(plan.status) ||
        (plan.componentOverrides != null && (typeof plan.componentOverrides !== 'object' ||
          Object.values(plan.componentOverrides).some((item) => !dishIds.has(item?.dishId))))) {
      errors.push(`Plan entry is invalid for ${String(plan?.date || 'an unknown date')}.`);
    }
  }
  for (const event of input.history) {
    const validItem = event?.kind === 'dish' ? dishIds.has(event.itemId) :
      event?.kind === 'combo' ? comboIds.has(event.itemId) : false;
    if (!validDate(event?.date) || !validItem || event.status !== 'cooked') {
      errors.push(`History entry is invalid for ${String(event?.date || 'an unknown date')}.`);
    }
  }
  const favouriteKeys = input.favourites.map((item) => item.key);
  const planDates = input.plans.map((item) => item.date);
  if (new Set(favouriteKeys).size !== favouriteKeys.length) errors.push('Favourites contain duplicate keys.');
  if (new Set(planDates).size !== planDates.length) errors.push('Plans contain duplicate dates.');
  const allowedCuisines = new Set(catalogue.dishes.map((item) => item.cuisine));
  const allowedCategories = new Set(catalogue.dishes.map((item) => item.category));
  const preferences = input.preferences;
  if (!Array.isArray(preferences.preferredCuisines) ||
      preferences.preferredCuisines.some((item) => !allowedCuisines.has(item))) {
    errors.push('Preferred cuisine references are invalid.');
  }
  if (!Array.isArray(preferences.preferredCategories) ||
      preferences.preferredCategories.some((item) => !allowedCategories.has(item))) {
    errors.push('Preferred category references are invalid.');
  }
  if (!Array.isArray(preferences.dislikedDishIds) ||
      preferences.dislikedDishIds.some((id) => !dishIds.has(id))) {
    errors.push('Permanently disliked dish references are invalid.');
  }
  if (!Array.isArray(preferences.dietaryRestrictions) ||
      preferences.dietaryRestrictions.some((value) => !['vegetarian','non-vegetarian'].includes(value)) ||
      new Set(preferences.dietaryRestrictions).size > 1) {
    errors.push('Dietary restriction values are invalid.');
  }
  if (preferences.timePreference != null &&
      !['under30', '30-45', '45-60', 'over60'].includes(preferences.timePreference)) {
    errors.push('The cooking-time preference is invalid.');
  }
  if (!['dish', 'combo'].includes(preferences.recommendationMode) ||
      !['system', 'light', 'dark'].includes(preferences.theme) ||
      !['en', 'ur-Latn', 'ur'].includes(preferences.language) ||
      typeof preferences.timezone !== 'string') {
    errors.push('Household preference settings are invalid.');
  }
  const feedbackTypes = new Set(['not-tonight', 'accepted']);
  for (const item of input.feedback) {
    const validItem = dishIds.has(item?.itemId) || comboIds.has(item?.itemId);
    if (!validDate(item?.date) || !validItem || !feedbackTypes.has(item?.type) ||
        item.key !== `${item.date}:${item.itemId}:${item.type}`) {
      errors.push(`Feedback entry is invalid for ${String(item?.date || 'an unknown date')}.`);
    }
  }
  return errors;
};

export const importHouseholdData = async (input) => {
  const errors = validateImport(input);
  if (errors.length) throw new TypeError(errors.join(' '));
  await database.transaction('rw', database.preferences, database.favourites, database.plans,
    database.history, database.feedback, database.metadata, async () => {
      await Promise.all([
        database.preferences.clear(),
        database.favourites.clear(),
        database.plans.clear(),
        database.history.clear(),
        database.feedback.clear()
      ]);
      await database.preferences.put({
        ...DEFAULT_PREFERENCES,
        ...input.preferences,
        language: input.preferences.language === 'ur' ? 'ur-Latn' : input.preferences.language,
        id: 'household'
      });
      if (input.favourites.length) await database.favourites.bulkPut(input.favourites);
      if (input.plans.length) await database.plans.bulkPut(input.plans);
      if (input.history.length) await database.history.bulkPut(input.history);
      if (input.feedback.length) await database.feedback.bulkPut(input.feedback);
      await database.metadata.put({ key: 'legacy-local-storage-migration', completedAt: new Date().toISOString() });
    });
};

export const closeDatabase = () => database.close();
