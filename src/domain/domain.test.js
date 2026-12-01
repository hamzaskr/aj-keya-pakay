import { describe, expect, it } from 'vitest';
import { catalogue } from '../data/catalogue.js';
import { addDays, daysBetween, fromDateKey, startOfWeek, toDateKey, weekKeys } from './date-utils.js';
import { normalizeSearchText, searchCatalogue } from './search.js';
import { isEligible, recommend } from './recommendation.js';
import { generateWeek } from './weekly-generator.js';

describe('date utilities', () => {
  it('uses local calendar keys and Monday-based weeks across year boundaries', () => {
    const date = fromDateKey('2024-12-31');
    expect(toDateKey(date)).toBe('2024-12-31');
    expect(weekKeys(startOfWeek(date))).toEqual([
      '2024-12-30', '2024-12-31', '2025-01-01', '2025-01-02',
      '2025-01-03', '2025-01-04', '2025-01-05'
    ]);
    expect(toDateKey(addDays(fromDateKey('2024-02-28'), 1))).toBe('2024-02-29');
    expect(daysBetween('2024-03-01', '2024-02-29')).toBe(1);
  });

  it('rejects invalid date-only values', () => {
    expect(() => fromDateKey('2024-02-30')).toThrow(RangeError);
  });
});

describe('catalogue search', () => {
  it('matches punctuation variants, aliases and Urdu without stripping Urdu letters', () => {
    const chicken = { ...catalogue.dishes.find((dish) => dish.id === 'chicken-karahi'), aliases: [] };
    chicken.aliases.push('Murgh Karahi');
    expect(searchCatalogue([chicken], '  murgh   karahi ').map((item) => item.id)).toEqual(['chicken-karahi']);
    expect(searchCatalogue([chicken], 'چکن کڑاہی').map((item) => item.id)).toEqual(['chicken-karahi']);
    expect(normalizeSearchText('چکن کڑاہی')).toContain('چکن');
  });

  it('includes enough unique food records and validates all meal references', () => {
    const ids = catalogue.dishes.map((dish) => dish.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(catalogue.desserts.map((dessert) => dessert.id)).size).toBe(catalogue.desserts.length);
    expect(catalogue.dishes.length + catalogue.desserts.length).toBeGreaterThanOrEqual(150);
    for (const combination of catalogue.combinations) {
      expect(ids).toContain(combination.mainDishId);
      for (const component of combination.components) expect(ids).toContain(component.dishId);
    }
  });
});

describe('recommendations', () => {
  const dishes = catalogue.dishes.filter((dish) => dish.mealRole !== 'side');

  it('never relaxes a vegetarian hard constraint or returns inactive dishes', () => {
    const meat = dishes.find((dish) => dish.dietaryTags.includes('non-vegetarian'));
    const inactive = { ...dishes[0], id: 'inactive', isActive: false };
    expect(isEligible(meat, { dietary: ['vegetarian'] }, {})).toBe(false);
    expect(isEligible(inactive, {}, {})).toBe(false);
  });

  it('applies mandatory time limits and returns no invalid fallback', () => {
    const result = recommend({
      candidates: dishes,
      dishes,
      filters: { mode: 'dish', maxMinutes: 45 },
      date: '2026-12-01',
      count: 10,
      random: () => 0
    });
    expect(result.length).toBeGreaterThan(0);
    expect(result.every(({ item }) => item.cookingTimeMinutes <= 45)).toBe(true);
    expect(recommend({
      candidates: dishes,
      dishes,
      filters: { mode: 'dish', maxMinutes: 1 },
      date: '2026-12-01'
    })).toEqual([]);
  });

  it('treats a more-than-60-minute household preference as a minimum, not a maximum', () => {
    const result = recommend({
      candidates: dishes,
      dishes,
      preferences: { timePreference: 'over60' },
      date: '2026-12-01',
      count: dishes.length,
      random: () => 0
    });
    expect(result.length).toBeGreaterThan(0);
    expect(result.every(({ item }) => item.cookingTimeMinutes > 60)).toBe(true);
  });

  it('keeps household dietary restrictions hard when a flow adds a conflicting filter', () => {
    const meat = dishes.find((dish) => dish.dietaryTags.includes('non-vegetarian'));
    expect(isEligible(
      meat,
      { dietary: ['non-vegetarian'] },
      { dietaryRestrictions: ['vegetarian'] }
    )).toBe(false);
  });

  it('excludes meal combinations containing a permanently disliked main dish', () => {
    const combination = catalogue.combinations[0];
    expect(isEligible(
      combination,
      { mode: 'combo', dishesById: new Map(dishes.map((dish) => [dish.id, dish])) },
      { dislikedDishIds: [combination.mainDishId] }
    )).toBe(false);
  });

  it('excludes rejected and permanently disliked dishes and can be seeded', () => {
    const only = dishes.slice(0, 3);
    const result = recommend({
      candidates: only,
      dishes,
      preferences: { dislikedDishIds: [only[0].id] },
      rejectedIds: [only[1].id],
      date: '2026-12-01',
      count: 3,
      random: () => 0
    });
    expect(result.map(({ item }) => item.id)).toEqual([only[2].id]);
  });

  it('returns distinct items for a multi-suggestion request', () => {
    const result = recommend({
      candidates: dishes,
      dishes,
      filters: { dietary: ['vegetarian'] },
      date: '2026-12-01',
      count: 5,
      random: () => 0.4
    });
    expect(result).toHaveLength(5);
    expect(new Set(result.map(({ item }) => item.id)).size).toBe(5);
  });
});

describe('weekly generation', () => {
  const weekStart = fromDateKey('2026-11-30');

  it('fills only open evenings by default and preserves locked and manual entries', () => {
    const currentPlan = {
      '2026-11-30': { date: '2026-11-30', kind: 'dish', itemId: 'daal-chawal', manual: true, locked: false, status: 'planned' },
      '2026-12-01': { date: '2026-12-01', kind: 'dish', itemId: 'chicken-karahi', manual: false, locked: true, status: 'planned' }
    };
    const result = generateWeek({
      weekStart, currentPlan, dishes: catalogue.dishes, combinations: catalogue.combinations,
      random: () => 0.5
    });
    expect(result.days['2026-11-30']).toBe(currentPlan['2026-11-30']);
    expect(result.days['2026-12-01']).toBe(currentPlan['2026-12-01']);
    expect(Object.keys(result.days)).toHaveLength(7);
    expect(new Set(Object.values(result.days).map((entry) => entry.itemId)).size).toBe(7);
  });

  it('does not repeat exact dishes when all seven days are newly generated', () => {
    const result = generateWeek({
      weekStart, dishes: catalogue.dishes, combinations: catalogue.combinations,
      random: () => 0.25
    });
    expect(Object.keys(result.days)).toHaveLength(7);
    expect(new Set(Object.values(result.days).map((entry) => entry.itemId)).size).toBe(7);
  });
});
