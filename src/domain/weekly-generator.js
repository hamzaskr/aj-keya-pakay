import { addDays, toDateKey, weekKeys } from './date-utils.js';
import { recommend } from './recommendation.js';

export const generateWeek = ({
  weekStart, currentPlan = {}, dishes, combinations, preferences = {}, favourites = [],
  history = [], replaceUnlocked = false, replaceManual = false, random = Math.random
}) => {
  const keys = weekKeys(weekStart);
  const proposed = {};
  const used = new Set();
  const protectedDays = new Set();

  for (const date of keys) {
    const entry = currentPlan[date];
    if (entry && (entry.locked || !replaceUnlocked || (entry.manual && !replaceManual))) {
      proposed[date] = entry;
      protectedDays.add(date);
      used.add(entry.itemId);
      if (entry.kind === 'combo') {
        const combination = combinations.find((item) => item.id === entry.itemId);
        if (combination) used.add(combination.mainDishId || combination.main);
      }
    }
  }

  for (let index = 0; index < keys.length; index += 1) {
    const date = keys[index];
    if (protectedDays.has(date)) continue;
    const priorDate = toDateKey(addDays(weekStart, index - 1));
    const planContext = { ...proposed };
    const dishChoices = recommend({
      candidates: dishes.filter((dish) => dish.mealRole !== 'side' && dish.isActive !== false),
      dishes,
      combinations,
      filters: { mode: 'dish' },
      preferences,
      favourites,
      history,
      plan: planContext,
      date,
      count: dishes.length,
      random
    });
    const combinationChoices = recommend({
      candidates: combinations.filter((combination) => combination.isActive !== false),
      dishes,
      combinations,
      filters: { mode: 'combo' },
      preferences,
      favourites,
      history,
      plan: planContext,
      date,
      count: combinations.length,
      random
    });
    const ranked = [...dishChoices, ...combinationChoices]
      .sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id));
    const unique = ranked.find(({ item }) => {
      const mainId = item.mainDishId || item.id;
      const exact = item.id;
      const previous = proposed[priorDate];
      const previousId = previous?.itemId;
      const previousMain = previous?.kind === 'combo'
        ? combinations.find((combo) => combo.id === previousId)?.mainDishId
        : previousId;
      return !used.has(exact) && !used.has(mainId) &&
        (!previousMain || dishes.find((dish) => dish.id === previousMain)?.category !==
          dishes.find((dish) => dish.id === mainId)?.category);
    }) || ranked.find(({ item }) => !used.has(item.mainDishId || item.id));

    if (!unique) continue;
    const isCombination = Boolean(unique.item.mainDishId);
    proposed[date] = {
      date,
      kind: isCombination ? 'combo' : 'dish',
      itemId: unique.item.id,
      dessertId: null,
      locked: false,
      manual: false,
      status: 'planned',
      source: 'weekly-generator',
      weekStart: toDateKey(weekStart),
      updatedAt: new Date().toISOString()
    };
    used.add(unique.item.id);
    used.add(unique.item.mainDishId || unique.item.id);
  }

  return {
    weekStart: toDateKey(weekStart),
    days: proposed,
    preservedDates: [...protectedDays],
    replacedDates: keys.filter((date) => currentPlan[date] && proposed[date] !== currentPlan[date]),
    emptyDates: keys.filter((date) => !proposed[date])
  };
};
