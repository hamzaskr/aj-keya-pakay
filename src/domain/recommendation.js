import { daysBetween } from './date-utils.js';

export const RECOMMENDATION_WEIGHTS = Object.freeze({
  favourite: 20,
  preferredCategory: 12,
  preferredCuisine: 10,
  timePreference: 10,
  occasion: 8,
  notCookedRecently: 10,
  cookedLastWeek: -25,
  sameCategoryYesterday: -12,
  sameCuisineYesterday: -5,
  plannedThisWeek: -15
});

export const timePreferenceRange = (preference) => ({
  under30: { maxMinutes: 29 },
  '30-45': { minMinutes: 30, maxMinutes: 45 },
  '45-60': { minMinutes: 45, maxMinutes: 60 },
  over60: { minMinutes: 61 }
}[preference] || null);

const isDish = (item) => item?.mealRole !== 'side' && item?.isActive !== false;
const matchesAny = (values, selected) => !selected?.length || selected.includes('Any') ||
  selected.some((value) => values?.includes(value));

export const isEligible = (item, filters = {}, preferences = {}, rejectedIds = []) => {
  if (!item || item.isActive === false || rejectedIds.includes(item.id)) return false;
  if (filters.mode === 'combo') {
    if (item.mainDishId == null || item.isActive === false) return false;
  } else if (!isDish(item)) return false;

  const main = filters.mode === 'combo'
    ? filters.dishesById?.get(item.mainDishId)
    : item;
  if (!main || main.isActive === false || main.mealRole === 'side') return false;
  if ((preferences.dislikedDishIds || []).some((id) => id === item.id || id === main.id)) return false;
  const dietary = [...new Set([
    ...(preferences.dietaryRestrictions || []),
    ...(filters.dietary || [])
  ])];
  if (dietary.includes('vegetarian') && !main.dietaryTags?.includes('vegetarian')) return false;
  if (dietary.includes('non-vegetarian') && !main.dietaryTags?.includes('non-vegetarian')) return false;
  if (filters.proteins?.length && filters.proteins[0] !== 'Any' &&
      !matchesAny(main.proteinTags || [], filters.proteins)) return false;
  if (filters.cuisines?.length && !matchesAny([main.cuisine, main.region], filters.cuisines)) return false;
  if (filters.cuisineAny?.length && !matchesAny([main.cuisine, main.region], filters.cuisineAny)) return false;
  if (filters.categories?.length && !matchesAny(main.categoryIds?.concat(main.category), filters.categories)) return false;
  if (filters.occasionAny?.length && !filters.occasionAny.some((value) =>
    main.occasions?.includes(value) || item.occasion?.includes(value) || item.occasions?.includes(value))) return false;
  if (filters.occasion && !main.occasions?.includes(filters.occasion) &&
      !item.occasion?.includes(filters.occasion) && !item.occasions?.includes(filters.occasion)) return false;
  if (filters.maxMinutes != null &&
      (main.cookingTimeMinutes == null || main.cookingTimeMinutes > filters.maxMinutes)) return false;
  if (filters.minMinutes != null &&
      (main.cookingTimeMinutes == null || main.cookingTimeMinutes < filters.minMinutes)) return false;
  const preferredTimeRange = timePreferenceRange(preferences.timePreference);
  if (preferredTimeRange &&
      (main.cookingTimeMinutes == null ||
       (preferredTimeRange.minMinutes != null && main.cookingTimeMinutes < preferredTimeRange.minMinutes) ||
       (preferredTimeRange.maxMinutes != null && main.cookingTimeMinutes > preferredTimeRange.maxMinutes))) return false;
  if (filters.effort && main.effort !== filters.effort) return false;
  if (filters.spice && main.spice !== filters.spice) return false;
  if (filters.quick && (main.cookingTimeMinutes == null || main.cookingTimeMinutes > 45)) return false;
  if (filters.style === 'simple' && main.effort === 'High') return false;
  if (filters.style === 'festive' && !main.occasions?.some((value) =>
    ['Guests', 'Wedding / Shadi', 'Mehndi', 'Eid', 'Ramadan', 'Iftar', 'Special celebration'].includes(value))) return false;
  if (filters.style === 'special' && !main.occasions?.some((value) =>
    ['Guests', 'Wedding / Shadi', 'Mehndi', 'Eid', 'Special celebration'].includes(value) && value !== 'Guests')) return false;
  if (filters.style === 'feast' && main.effort !== 'High' &&
      !main.occasions?.some((value) => ['Wedding / Shadi', 'Mehndi', 'Eid', 'Special celebration'].includes(value))) return false;
  return true;
};

const mainDish = (item, mode, dishesById) => mode === 'combo'
  ? dishesById.get(item.mainDishId)
  : item;

const scoreCandidate = (item, context, weights) => {
  const { mode, dishesById, preferences, favourites, history, plan, date } = context;
  const main = mainDish(item, mode, dishesById);
  let score = 0;
  const reasons = [];
  if (favourites.has(item.id) || favourites.has(main.id)) {
    score += weights.favourite;
    reasons.push('A household favourite');
  }
  if ((preferences.preferredCategories || []).includes(main.category)) {
    score += weights.preferredCategory;
    reasons.push('Matches a preferred category');
  }
  if ((preferences.preferredCuisines || []).includes(main.cuisine)) {
    score += weights.preferredCuisine;
    reasons.push('Matches a preferred cuisine');
  }
  if (context.filters?.maxMinutes != null && main.cookingTimeMinutes != null &&
      main.cookingTimeMinutes <= context.filters.maxMinutes) {
    score += weights.timePreference;
    reasons.push('Fits the selected time');
  }
  const preferredTimeRange = timePreferenceRange(preferences.timePreference);
  if (preferredTimeRange && main.cookingTimeMinutes != null &&
      (preferredTimeRange.minMinutes == null || main.cookingTimeMinutes >= preferredTimeRange.minMinutes) &&
      (preferredTimeRange.maxMinutes == null || main.cookingTimeMinutes <= preferredTimeRange.maxMinutes)) {
    score += weights.timePreference;
    reasons.push('Fits your usual cooking time');
  }
  if (context.filters?.occasion && main.occasions?.includes(context.filters.occasion)) {
    score += weights.occasion;
    reasons.push('Fits the occasion');
  }

  const cooked = history.filter((event) => event.status === 'cooked' &&
    (event.itemId === item.id || event.itemId === main.id));
  const mostRecent = cooked.map((event) => event.date).sort().at(-1);
  if (!mostRecent || daysBetween(date, mostRecent) > 30) {
    score += weights.notCookedRecently;
    reasons.push('Not cooked recently');
  } else if (daysBetween(date, mostRecent) <= 7) {
    score += weights.cookedLastWeek;
  }

  const yesterday = plan.get(context.yesterday);
  const yesterdayDish = yesterday && (yesterday.kind === 'combo'
    ? context.combinationsById.get(yesterday.itemId)?.mainDishId
    : yesterday.itemId);
  const yesterdayRecord = yesterdayDish && dishesById.get(yesterdayDish);
  if (yesterdayRecord?.category === main.category) score += weights.sameCategoryYesterday;
  if (yesterdayRecord?.cuisine === main.cuisine) score += weights.sameCuisineYesterday;
  if ([...plan.entries()].some(([day, entry]) => day !== date &&
      (entry.itemId === item.id || entry.itemId === main.id))) score += weights.plannedThisWeek;
  return { item, score, reasons };
};

export const recommend = ({
  candidates, dishes = [], combinations = [], filters = {}, preferences = {}, favourites = [],
  history = [], plan = {}, date, rejectedIds = [], count = 1, random = Math.random,
  weights = RECOMMENDATION_WEIGHTS
}) => {
  const dishesById = new Map(dishes.map((item) => [item.id, item]));
  const combinationsById = new Map(combinations.map((item) => [item.id, item]));
  const planMap = plan instanceof Map ? plan : new Map(Object.entries(plan));
  const sortedHistory = [...history].sort((a, b) => a.date.localeCompare(b.date));
  const yesterday = date ? new Date(`${date}T12:00:00`) : new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const context = {
    mode: filters.mode || 'dish', dishesById, combinationsById, preferences,
    favourites: new Set(favourites), history: sortedHistory, plan: planMap,
    date, yesterday: `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`,
    filters
  };
  const eligible = candidates
    .filter((item) => isEligible(item, { ...filters, dishesById }, preferences, rejectedIds))
    .map((item) => scoreCandidate(item, context, weights))
    .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
  if (!eligible.length) return [];

  const requested = Math.max(1, Math.min(Number(count) || 1, eligible.length));
  const shortlist = eligible.slice(0, Math.min(eligible.length, Math.max(requested, requested * 3)));
  const selected = [];
  while (selected.length < requested && shortlist.length) {
    const highest = shortlist[0].score;
    const poolEnd = shortlist.findIndex((entry) => entry.score < highest - 12);
    const pool = shortlist.splice(0, poolEnd < 0 ? shortlist.length : poolEnd);
    const index = Math.min(pool.length - 1, Math.floor(Math.max(0, Math.min(0.999999, random())) * pool.length));
    selected.push(pool[index]);
    shortlist.push(...pool.filter((_, position) => position !== index));
    shortlist.sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
  }
  return selected;
};
