import { catalogue } from '../data/catalogue.js';
import {
  formatDate, isHinglish, localizedItemText, normalizeLanguage, t, translatePhrase
} from '../localization/strings.js';
import { addDays, fromDateKey, startOfWeek, toDateKey } from '../domain/date-utils.js';
import { icon } from './icons.js';
import {
  combinationCard, dessertCard, dishCard, emptyState, escapeHtml, foodTile, tags
} from './components.js';

const dateLabel = (key, language, options = { weekday: 'long', month: 'long', day: 'numeric' }) =>
  formatDate(key, language, options);
const allFavourites = (data, type) => new Set(data.favourites
  .filter((entry) => entry.type === type).map((entry) => entry.itemId));
const pageTitle = (key, language) => t(key, language);
const localizedText = (text, language) => `
  <span class="localized-text" lang="${normalizeLanguage(language)}" dir="ltr">${escapeHtml(text)}</span>`;
const intro = (eyebrow, title, copy, language = 'en') => `
  <header class="page-intro">
    <p class="eyebrow">${escapeHtml(eyebrow)}</p>
    <h1>${localizedText(title, language)}</h1>
    <p class="intro-copy">${escapeHtml(copy)}</p>
  </header>`;
const optionList = (items, selected, emptyLabel = 'All') => [
  `<option value="">${escapeHtml(emptyLabel)}</option>`,
  ...items.map((item) => `<option value="${escapeHtml(item)}" ${selected === item ? 'selected' : ''}>${escapeHtml(item)}</option>`)
].join('');

const renderSuggestion = (ctx) => {
  const { suggestion, state, data, todayPlan } = ctx;
  if (!suggestion) return `<section class="suggestion-empty">${emptyState(
    'No dinner fits these filters yet',
    'Try clearing an optional filter. Dietary restrictions and permanently disliked dishes will stay respected.',
    'clear-dinner-filters', 'Clear optional filters'
  )}</section>`;
  const { item, reasons } = suggestion;
  const isCombo = state.mode === 'combo';
  const mainDish = isCombo ? ctx.dishesById.get(item.mainDishId || item.main) : item;
  const itemName = localizedItemText(item, 'name', state.language);
  const description = localizedItemText(item, 'description', state.language) ||
    localizedItemText(mainDish, 'description', state.language) || 'A dinner idea for your household menu.';
  const selected = todayPlan?.itemId === item.id && todayPlan?.kind === (isCombo ? 'combo' : 'dish');
  const favouriteIds = allFavourites(data, isCombo ? 'combo' : 'dish');
  return `
    <article class="suggestion-card">
      <div class="suggestion-art">${foodTile(mainDish || item, 'suggestion-tile')}
        <span class="suggestion-badge">${isCombo ? 'Complete dinner' : 'Tonight’s idea'}</span>
        ${ctx.favoriteMarkup(isCombo ? 'combo' : 'dish', item.id, itemName, favouriteIds.has(item.id))}
      </div>
      <div class="suggestion-copy">
        <p class="eyebrow">${escapeHtml(translatePhrase(mainDish?.cuisine || item.cuisine || '', state.language))}
          <span aria-hidden="true">·</span> ${escapeHtml(translatePhrase(mainDish?.category || 'Curated dinner', state.language))}</p>
        <h2>${escapeHtml(itemName)}</h2>
        ${!isHinglish(state.language) && mainDish?.urdu ? `<p class="urdu-name" lang="ur" dir="rtl">${escapeHtml(mainDish.urdu)}</p>` : ''}
        <p class="description">${escapeHtml(description)}</p>
        <div class="suggestion-actions">
          <button class="button button-primary" type="button" data-action="choose-tonight" data-kind="${isCombo ? 'combo' : 'dish'}" data-id="${escapeHtml(item.id)}">${localizedText(t(selected ? 'selectedTonight' : 'chooseTonight', state.language), state.language)} ${icon('ArrowRight', 16)}</button>
          <button class="button button-secondary" type="button" data-action="get-another">${icon('Shuffle', 16)} ${localizedText(t('getAnother', state.language), state.language)}</button>
          <button class="button button-quiet" type="button" data-action="not-tonight" data-kind="${isCombo ? 'combo' : 'dish'}" data-id="${escapeHtml(item.id)}">${localizedText(t('notTonight', state.language), state.language)}</button>
        </div>
        <div class="metadata-row">
          ${mainDish?.cookingTimeMinutes != null ? `<span>${icon('Clock3', 16)} About ${mainDish.cookingTimeMinutes} min</span>` : '<span>Time estimate unavailable</span>'}
          ${mainDish?.effort ? `<span>${escapeHtml(translatePhrase(mainDish.effort, state.language))} ${translatePhrase('effort', state.language)}</span>` : ''}
          ${mainDish?.spice ? `<span>${escapeHtml(translatePhrase(mainDish.spice, state.language))} ${translatePhrase('spice', state.language)}</span>` : ''}
        </div>
        ${isCombo ? `<div class="suggestion-components"><strong>${translatePhrase('Alongside', state.language)}</strong><ul>${(item.components || []).map((component) => `<li>${escapeHtml(localizedItemText(ctx.dishesById.get(component.dishId), 'name', state.language) || translatePhrase(component.label, state.language))}</li>`).join('')}</ul></div>` : ''}
        <div class="suggestion-tags">${tags(mainDish?.occasions?.slice(0, 3) || item.occasion || [], state.language)}</div>
        ${reasons?.length ? `<p class="recommendation-reason">${escapeHtml(translatePhrase(reasons[0], state.language))}</p>` : ''}
        ${todayPlan?.status === 'cooked' ? '<p class="inline-status status-success">Cooked today</p>' : ''}
      </div>
    </article>`;
};

const renderTonight = (ctx) => {
  const { state, data, todayKey, todayPlan } = ctx;
  const filters = state.dinnerFilters;
  const modeCandidates = state.mode === 'combo'
    ? catalogue.combinations.filter((item) => item.isActive !== false)
    : catalogue.dishes.filter((item) => item.mealRole !== 'side' && item.isActive !== false);
  const quickCategories = [...new Set(modeCandidates.flatMap((item) => {
    if (state.mode === 'combo') {
      const main = ctx.dishesById.get(item.mainDishId || item.main);
      return main ? [main.category] : [];
    }
    return [item.category];
  }))].slice(0, 6);
  return `
    <section class="tonight-head">
      <div>
        <p class="eyebrow">${dateLabel(todayKey, state.language)}</p>
        <h1>${localizedText(pageTitle('titleTonight', state.language), state.language)}</h1>
        <p class="intro-copy">Choosing a dinner adds it to your plan; it won't mark it as cooked.</p>
      </div>
      <button class="button button-secondary" type="button" data-action="surprise">${icon('Sparkles', 17)} ${localizedText(t('surprise', state.language), state.language)}</button>
    </section>
    ${todayPlan ? `<div class="planned-banner"><span>${icon(todayPlan.status === 'cooked' ? 'Check' : 'CalendarCheck', 18)}</span><p><strong>Tonight is planned</strong><span>${escapeHtml(ctx.planLabel(todayPlan))} · ${todayPlan.status === 'cooked' ? 'Cooked' : 'Planned'}</span></p><button class="text-button" type="button" data-action="edit-date" data-date="${todayKey}">Edit dinner</button></div>` : ''}
    <div class="mode-switch" role="group" aria-label="Recommendation type">
      <button type="button" data-action="set-mode" data-mode="dish" aria-pressed="${state.mode === 'dish'}">${icon('CookingPot', 17)} Single dish</button>
      <button type="button" data-action="set-mode" data-mode="combo" aria-pressed="${state.mode === 'combo'}">${icon('UtensilsCrossed', 17)} Complete dinner</button>
    </div>
    ${renderSuggestion(ctx)}
    <section class="filter-section" aria-labelledby="quick-filters-title">
      <div class="section-heading"><div><p class="eyebrow">QUICK FILTERS</p><h2 id="quick-filters-title">What sounds good?</h2></div>
        <button class="text-button" type="button" data-action="dinner-filters">${icon('SlidersHorizontal', 16)} More filters</button></div>
      <div class="filter-chips">
        <button class="filter-chip ${filters.dietary?.includes('vegetarian') ? 'is-selected' : ''}" type="button" data-action="quick-diet" data-value="vegetarian" aria-pressed="${filters.dietary?.includes('vegetarian') || false}">${icon('Leaf', 15)} Vegetarian</button>
        ${quickCategories.map((category) => `<button class="filter-chip ${filters.categories?.includes(category) ? 'is-selected' : ''}" type="button" data-action="quick-category" data-value="${escapeHtml(category)}" aria-pressed="${filters.categories?.includes(category) || false}">${escapeHtml(category)}</button>`).join('')}
        <button class="filter-chip ${filters.quick ? 'is-selected' : ''}" type="button" data-action="quick-time" aria-pressed="${Boolean(filters.quick)}">${icon('Clock3', 15)} Quick, under 45 min</button>
      </div>
    </section>
    <section class="below-section">
      <div class="section-heading"><h2>Favourites</h2><button class="text-button" type="button" data-action="open-favourites">See all ${icon('ArrowRight', 15)}</button></div>
      <div class="mini-favourites">${[
    ...catalogue.dishes.filter((dish) => allFavourites(data, 'dish').has(dish.id)).slice(0, 3)
  ].map((dish) => dishCard(dish, allFavourites(data, 'dish'), state.language)).join('') || '<p class="muted-copy">Favourite dishes, desserts and meals appear here once saved.</p>'}</div>
    </section>`;
};

const renderExplore = (ctx) => {
  const { state, data } = ctx;
  const filters = state.exploreFilters;
  const favouriteIds = allFavourites(data, 'dish');
  let items = catalogue.dishes.filter((dish) => dish.isActive !== false);
  if (state.search) items = ctx.search(items, state.search);
  if (filters.category) items = items.filter((dish) => dish.category === filters.category || dish.categoryIds?.includes(filters.category));
  if (filters.cuisine) items = items.filter((dish) => dish.cuisine === filters.cuisine);
  if (filters.region) items = items.filter((dish) => dish.region === filters.region);
  if (filters.dietary === 'vegetarian') items = items.filter((dish) => dish.dietaryTags?.includes('vegetarian'));
  if (filters.dietary === 'non-vegetarian') items = items.filter((dish) => dish.dietaryTags?.includes('non-vegetarian'));
  if (filters.occasion) items = items.filter((dish) => dish.occasions?.includes(filters.occasion));
  if (filters.maxMinutes) items = items.filter((dish) => dish.cookingTimeMinutes != null && dish.cookingTimeMinutes <= Number(filters.maxMinutes));
  if (filters.effort) items = items.filter((dish) => dish.effort === filters.effort);
  if (filters.spice) items = items.filter((dish) => dish.spice === filters.spice);
  if (filters.favourites) items = items.filter((dish) => favouriteIds.has(dish.id));
  if (state.sort === 'alphabetical') items.sort((a, b) => a.name.localeCompare(b.name));
  if (state.sort === 'time') items.sort((a, b) => (a.cookingTimeMinutes ?? Infinity) - (b.cookingTimeMinutes ?? Infinity));
  if (state.sort === 'favourites') items.sort((a, b) => Number(favouriteIds.has(b.id)) - Number(favouriteIds.has(a.id)));
  if (state.sort === 'featured') items.sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured));
  const categories = [...new Set(catalogue.dishes.map((dish) => dish.category))].sort();
  const cuisines = [...new Set(catalogue.dishes.map((dish) => dish.cuisine))].sort();
  const regions = [...new Set(catalogue.dishes.map((dish) => dish.region).filter(Boolean))].sort();
  const activeFilters = Object.entries(filters).filter(([, value]) => value && value !== false);
  return `
    ${intro('THE HOUSEHOLD CATALOGUE', t('titleExplore', state.language), 'Search English, Urdu and Roman Urdu names, aliases, cuisines or categories.', state.language)}
    <div class="search-tools">
      <label class="search-field">${icon('Search', 18)}<span class="sr-only">${t('searchDishes', state.language)}</span>
        <input id="dish-search" type="search" lang="${normalizeLanguage(state.language)}" dir="ltr" value="${escapeHtml(state.search)}" placeholder="${t('searchDishes', state.language)}" autocomplete="off"></label>
      <button class="button button-secondary" type="button" data-action="open-explore-filters">${icon('SlidersHorizontal', 17)} Filters${activeFilters.length ? ` (${activeFilters.length})` : ''}</button>
      <label class="select-label">Sort by
        <select id="sort-select" aria-label="Sort dishes">
          <option value="featured" ${state.sort === 'featured' ? 'selected' : ''}>Featured</option>
          <option value="alphabetical" ${state.sort === 'alphabetical' ? 'selected' : ''}>Alphabetical</option>
          <option value="time" ${state.sort === 'time' ? 'selected' : ''}>Shortest estimated time</option>
          <option value="favourites" ${state.sort === 'favourites' ? 'selected' : ''}>Favourites first</option>
        </select>
      </label>
    </div>
    <div class="filter-chips category-filter" aria-label="Dish categories">
      <button class="filter-chip ${!filters.category ? 'is-selected' : ''}" type="button" data-action="set-explore-category" data-value="">All dishes</button>
      ${categories.map((category) => `<button class="filter-chip ${filters.category === category ? 'is-selected' : ''}" type="button" data-action="set-explore-category" data-value="${escapeHtml(category)}">${escapeHtml(category)}</button>`).join('')}
    </div>
    <div class="results-heading"><p><strong>${items.length}</strong> dishes</p>${activeFilters.length ? '<button class="text-button" type="button" data-action="clear-explore-filters">Clear filters</button>' : ''}</div>
    <div class="food-grid">${items.length ? items.map((dish) => dishCard(dish, favouriteIds, state.language)).join('') :
    emptyState('No dishes match your search', t('empty', state.language), 'clear-explore-filters', 'Clear filters')}</div>
    <p class="content-note">Dish information only. Recipes, ingredients and cooking instructions are not included.</p>
    <template id="explore-filter-options" data-categories="${escapeHtml(JSON.stringify(categories))}" data-cuisines="${escapeHtml(JSON.stringify(cuisines))}" data-regions="${escapeHtml(JSON.stringify(regions))}"></template>`;
};

const renderMeals = (ctx) => {
  const favouriteIds = allFavourites(ctx.data, 'combo');
  const query = ctx.search(catalogue.combinations, ctx.state.mealSearch);
  const filtered = query.filter((meal) => {
    if (ctx.state.mealCategory === 'Vegetarian') {
      const main = ctx.dishesById.get(meal.mainDishId || meal.main);
      return main?.dietaryTags?.includes('vegetarian');
    }
    if (ctx.state.mealCategory === 'Celebrations') return meal.occasion?.some((item) =>
      ['Eid', 'Wedding / Shadi', 'Mehndi', 'Special celebration'].includes(item));
    if (ctx.state.mealCategory === 'Everyday') return meal.occasion?.some((item) => ['Everyday', 'Family dinner'].includes(item));
    return true;
  });
  return `
    ${intro('CURATED DINNER PAIRINGS', t('titleMeals', ctx.state.language), 'Complete dinner ideas with one main and compatible accompaniments.', ctx.state.language)}
    <div class="search-tools">
      <label class="search-field">${icon('Search', 18)}<span class="sr-only">Search meal combinations</span><input id="meal-search" type="search" lang="${normalizeLanguage(ctx.state.language)}" dir="ltr" value="${escapeHtml(ctx.state.mealSearch)}" placeholder="Search combinations or cuisine"></label>
      <div class="filter-chips">
        ${['All', 'Everyday', 'Vegetarian', 'Celebrations'].map((value) =>
    `<button class="filter-chip ${ctx.state.mealCategory === value ? 'is-selected' : ''}" type="button" data-action="set-meal-category" data-value="${value}">${value}</button>`).join('')}
      </div>
    </div>
    <p class="results-heading"><strong>${filtered.length}</strong> curated meals</p>
    <div class="combination-grid">${filtered.length ? filtered.map((meal) =>
    combinationCard(meal, ctx.dishesById, favouriteIds, ctx.state.language)).join('') :
    emptyState('No meal combinations found', 'Try another search or category.')}</div>
    <p class="content-note">Accompaniments are curated as a complete meal; they are not recipes.</p>`;
};

const renderMeetha = (ctx) => {
  const { state, data } = ctx;
  const favouriteIds = allFavourites(data, 'dessert');
  let items = catalogue.desserts.filter((dessert) => dessert.isActive !== false);
  if (state.dessertSearch) items = ctx.search(items, state.dessertSearch);
  if (state.dessertCategory) items = items.filter((dessert) => dessert.category === state.dessertCategory);
  if (state.dessertCuisine) items = items.filter((dessert) => dessert.cuisine === state.dessertCuisine);
  if (state.dessertOccasion) items = items.filter((dessert) => dessert.occasions?.includes(state.dessertOccasion));
  if (state.showDessertFavourites) items = items.filter((dessert) => favouriteIds.has(dessert.id));
  const categories = [...new Set(catalogue.desserts.map((dessert) => dessert.category))].sort();
  const cuisines = [...new Set(catalogue.desserts.map((dessert) => dessert.cuisine))].sort();
  const occasions = [...new Set(catalogue.desserts.flatMap((dessert) => dessert.occasions || []))].sort();
  return `
    ${intro('PAKISTANI & SOUTH ASIAN SWEETS', t('titleMeetha', state.language), 'A dessert is always optional. Browse by category or occasion, then add a sweet to a planned dinner.', state.language)}
    <div class="dessert-callout"><span aria-hidden="true">🍮</span><div><strong>Leave room for Meetha</strong><p>Choose an optional dessert for tonight or any planned dinner.</p></div><button class="button button-secondary" type="button" data-action="dessert-surprise">${icon('Shuffle', 16)} Suggest a dessert</button></div>
    <div class="search-tools">
      <label class="search-field">${icon('Search', 18)}<span class="sr-only">${t('searchDesserts', state.language)}</span>
        <input id="dessert-search" type="search" lang="${normalizeLanguage(state.language)}" dir="ltr" value="${escapeHtml(state.dessertSearch)}" placeholder="${t('searchDesserts', state.language)}"></label>
      <label class="select-label">Category<select id="dessert-category">${optionList(categories, state.dessertCategory, 'All categories')}</select></label>
      <label class="select-label">Cuisine<select id="dessert-cuisine">${optionList(cuisines, state.dessertCuisine, 'All cuisines')}</select></label>
      <label class="select-label">Occasion<select id="dessert-occasion">${optionList(occasions, state.dessertOccasion, 'Any occasion')}</select></label>
      <button class="filter-chip ${state.showDessertFavourites ? 'is-selected' : ''}" type="button" data-action="toggle-dessert-favourites" aria-pressed="${state.showDessertFavourites}">${icon('Heart', 15)} Favourites</button>
    </div>
    <p class="results-heading"><strong>${items.length}</strong> desserts</p>
    <div class="food-grid">${items.length ? items.map((dessert) =>
    dessertCard(dessert, favouriteIds, state.language)).join('') : emptyState('No desserts found', t('empty', state.language))}</div>`;
};

const renderPlanner = (ctx) => {
  const weekStart = addDays(startOfWeek(fromDateKey(ctx.todayKey)), ctx.state.weekOffset * 7);
  const keys = Array.from({ length: 7 }, (_, index) => toDateKey(addDays(weekStart, index)));
  const filled = keys.filter((date) => ctx.data.plans[date]).length;
  const start = dateLabel(keys[0], ctx.state.language, { month: 'short', day: 'numeric' });
  const end = dateLabel(keys[6], ctx.state.language, { month: 'short', day: 'numeric', year: 'numeric' });
  return `
    <section class="planner-heading">
      <div>${intro('YOUR HOUSEHOLD DINNER PLAN', t('titlePlanner', ctx.state.language), 'Plan the seven evenings at your own pace. Leave any day open.', ctx.state.language)}</div>
      <button class="button button-primary" type="button" data-action="generate-week">${icon('Sparkles', 17)} ${t('generateWeek', ctx.state.language)}</button>
    </section>
    <section class="planner-board" aria-label="Dinner plan for ${escapeHtml(start)} to ${escapeHtml(end)}">
      <header class="planner-toolbar">
        <div><p class="eyebrow">MONDAY – SUNDAY</p><h2>${escapeHtml(start)} – ${escapeHtml(end)}</h2><p class="muted-copy">${filled} of 7 evenings planned</p></div>
        <div class="planner-week-controls">
          <button class="icon-button" type="button" data-action="change-week" data-step="-1" aria-label="Previous week">${icon('ChevronLeft', 18)}</button>
          <button class="button button-secondary" type="button" data-action="current-week">This week</button>
          <button class="icon-button" type="button" data-action="change-week" data-step="1" aria-label="Next week">${icon('ChevronRight', 18)}</button>
        </div>
      </header>
      <div class="week-progress" role="progressbar" aria-label="${filled} of 7 evenings planned" aria-valuemin="0" aria-valuemax="7" aria-valuenow="${filled}"><span style="width:${filled / 7 * 100}%"></span></div>
      <div class="planner-days">${keys.map((date) => {
    const entry = ctx.data.plans[date];
    const item = entry ? ctx.itemForEntry(entry) : null;
    const dessert = entry?.dessertId ? ctx.dessertsById.get(entry.dessertId) : null;
    const today = date === ctx.todayKey;
    const dayLabel = dateLabel(date, ctx.state.language, { weekday: 'long' });
    return `<article class="planner-day ${today ? 'is-today' : ''} ${entry?.locked ? 'is-locked' : ''}" data-date="${date}">
        <div class="planner-day-heading"><div><p class="eyebrow">${escapeHtml(dateLabel(date, ctx.state.language, { weekday: 'short' }))}</p><time datetime="${date}">${escapeHtml(dateLabel(date, ctx.state.language, { month: 'short', day: 'numeric' }))}</time></div>
          <div class="day-badges">${today ? '<span class="tag">Today</span>' : ''}${entry?.locked ? `<span class="tag">${icon('LockKeyhole', 13)} Locked</span>` : ''}</div></div>
        ${entry && item ? `<div class="planned-meal">
            ${foodTile(entry.kind === 'combo' ? ctx.dishesById.get(item.mainDishId || item.main) || item : item, 'planner-art')}
            <div class="planned-meal-copy"><p class="eyebrow">${translatePhrase(entry.kind === 'combo' ? 'Complete dinner' : 'Main dish', ctx.state.language)}</p><h3>${escapeHtml(localizedItemText(item, 'name', ctx.state.language))}</h3>
              ${dessert ? `<p class="dessert-line">${icon('CakeSlice', 14)} ${escapeHtml(localizedItemText(dessert, 'name', ctx.state.language))}</p>` : ''}
              <span class="status-text status-${entry.status}">${entry.status === 'cooked' ? 'Cooked' : entry.status === 'skipped' ? 'Skipped' : 'Planned'}</span></div>
          </div>
          <div class="day-actions">
            <button class="button button-secondary" type="button" data-action="edit-date" data-date="${date}">${icon('Pencil', 15)} Edit ${escapeHtml(dayLabel)}</button>
            <button class="icon-button" type="button" data-action="day-options" data-date="${date}" aria-label="More actions for ${escapeHtml(dayLabel)}">${icon('Settings2', 17)}</button>
          </div>` :
      `<div class="open-evening"><span aria-hidden="true">◌</span><p>Open evening</p><button class="button button-secondary" type="button" data-action="edit-date" data-date="${date}">${icon('Plus', 16)} Plan ${escapeHtml(dayLabel)}</button></div>`}
      </article>`;
  }).join('')}</div>
      ${!filled ? `<div class="planner-empty-note"><p>Your week is open. Start with one dinner, or get ideas for the whole week.</p>
        <button class="text-button" type="button" data-action="browse-explore">Browse dishes</button>
        <button class="text-button" type="button" data-action="browse-meals">Browse Meals</button></div>` : ''}
      <p class="content-note">Your household data stays in this browser. Export a backup from Settings.</p>
    </section>`;
};

const renderSettings = (ctx) => {
  const { data, state } = ctx;
  const favourites = data.favourites.map((favourite) => {
    const item = favourite.type === 'combo' ? ctx.combinationsById.get(favourite.itemId) :
      favourite.type === 'dessert' ? ctx.dessertsById.get(favourite.itemId) : ctx.dishesById.get(favourite.itemId);
    return item && { ...favourite, item };
  }).filter(Boolean);
  const cuisineOptions = [...new Set(catalogue.dishes.map((dish) => dish.cuisine))].sort();
  const categoryOptions = [...new Set(catalogue.dishes.filter((dish) => dish.mealRole !== 'side').map((dish) => dish.category))].sort();
  const checks = (name, options, selected) => options.map((value) =>
    `<label class="check-option"><input type="checkbox" name="${name}" value="${escapeHtml(value)}" ${selected.includes(value) ? 'checked' : ''}><span>${escapeHtml(value)}</span></label>`
  ).join('');
  const dietaryOptions = [
    ['', 'No dietary restriction'],
    ['vegetarian', 'Vegetarian'],
    ['non-vegetarian', 'Non-vegetarian']
  ];
  const history = [...data.history].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  return `
    ${intro('YOUR HOUSEHOLD', t('settings', state.language), 'Your preferences and plans are stored on this device. They do not sync to other devices.', state.language)}
    <form id="settings-form" class="settings-form">
      <section class="settings-panel"><p class="eyebrow">RECOMMENDATIONS</p><h2>Food preferences</h2>
        <fieldset><legend>Dietary restriction</legend><div class="check-grid">${dietaryOptions.map(([value, label]) =>
    `<label class="check-option"><input type="radio" name="dietaryRestrictions" value="${value}" ${data.preferences.dietaryRestrictions?.[0] === value || (!value && !data.preferences.dietaryRestrictions?.length) ? 'checked' : ''}><span>${label}</span></label>`
  ).join('')}</div></fieldset>
        <fieldset><legend>Preferred cuisines</legend><div class="check-grid">${checks('preferredCuisines',cuisineOptions,data.preferences.preferredCuisines || [])}</div></fieldset>
        <fieldset><legend>Preferred categories</legend><div class="check-grid">${checks('preferredCategories',categoryOptions,data.preferences.preferredCategories || [])}</div></fieldset>
        <div class="settings-select-grid">
          <label class="select-label">Default dinner type<select name="recommendationMode"><option value="dish" ${data.preferences.recommendationMode === 'dish' ? 'selected' : ''}>Single dish</option><option value="combo" ${data.preferences.recommendationMode === 'combo' ? 'selected' : ''}>Complete dinner</option></select></label>
          <label class="select-label">Preferred cooking-time range<select name="timePreference"><option value="">No preference</option>${[['under30','Under 30 min'],['30-45','30–45 min'],['45-60','45–60 min'],['over60','More than 60 min']].map(([value,label]) => `<option value="${value}" ${String(data.preferences.timePreference ?? '') === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
          <label class="select-label">Effort preference<select name="effortPreference"><option value="">No preference</option>${['Easy','Medium','High'].map((value) => `<option ${data.preferences.effortPreference === value ? 'selected' : ''}>${value}</option>`).join('')}</select></label>
          <label class="select-label">Spice preference<select name="spicePreference"><option value="">No preference</option>${['Mild','Medium','Hot'].map((value) => `<option ${data.preferences.spicePreference === value ? 'selected' : ''}>${value}</option>`).join('')}</select></label>
        </div>
      </section>
      <section class="settings-panel"><p class="eyebrow">APPEARANCE & LANGUAGE</p><h2>Make it comfortable</h2>
        <div class="settings-select-grid">
          <label class="select-label">Appearance<select name="theme"><option value="system" ${data.preferences.theme === 'system' ? 'selected' : ''}>Use device setting</option><option value="light" ${data.preferences.theme === 'light' ? 'selected' : ''}>Light</option><option value="dark" ${data.preferences.theme === 'dark' ? 'selected' : ''}>Dark</option></select></label>
          <label class="select-label">Language<select name="language"><option value="en" ${data.preferences.language === 'en' ? 'selected' : ''}>English</option><option value="ur-Latn" ${isHinglish(data.preferences.language) ? 'selected' : ''}>Hinglish (Roman Urdu)</option></select></label>
          <label class="select-label">Household timezone<select name="timezone">${['Asia/Karachi','UTC','Asia/Dubai','Europe/London','America/New_York'].map((value) => `<option value="${value}" ${data.preferences.timezone === value ? 'selected' : ''}>${value}</option>`).join('')}</select></label>
        </div><p class="content-note">Hinglish displays Urdu in Latin letters. The app layout and navigation stay in their usual positions.</p>
      </section>
      <div class="settings-save-row"><button class="button button-primary" type="submit">Save household preferences</button><span class="content-note">Changes are saved on this device.</span></div>
    </form>
    <section class="settings-panel"><p class="eyebrow">SAVED FOR YOUR HOUSEHOLD</p><h2>${t('favourites', state.language)}</h2>
      ${favourites.length ? `<ul class="settings-list">${favourites.map(({ type, item }) => `<li><span>${escapeHtml(localizedItemText(item, 'name', state.language))} <small>${translatePhrase(type, state.language)}</small></span><button class="text-button" type="button" data-action="toggle-favourite" data-type="${type}" data-id="${escapeHtml(item.id)}">Remove</button></li>`).join('')}</ul>` : '<p class="muted-copy">Your saved dishes, desserts and meals will appear here.</p>'}
      ${data.preferences.dislikedDishIds?.length ? `<h3>Not in recommendations</h3><ul class="settings-list">${data.preferences.dislikedDishIds.map((id) => {
    const dish = ctx.dishesById.get(id);
    return dish ? `<li><span>${escapeHtml(localizedItemText(dish, 'name', state.language))}</span><button class="text-button" type="button" data-action="restore-disliked" data-id="${escapeHtml(id)}">Allow again</button></li>` : '';
  }).join('')}</ul>` : ''}</section>
    <section class="settings-panel"><p class="eyebrow">DINNER HISTORY</p><h2>Recently cooked</h2>
      ${history.length ? `<ul class="settings-list">${history.map((event) => {
    const item = event.kind === 'combo' ? ctx.combinationsById.get(event.itemId) : ctx.dishesById.get(event.itemId);
    return `<li><span>${escapeHtml(localizedItemText(item, 'name', state.language) || 'Unavailable dish')} <small>${escapeHtml(dateLabel(event.date, state.language, { month: 'short', day: 'numeric', year: 'numeric' }))}</small></span></li>`;
  }).join('')}</ul>` : '<p class="muted-copy">Dinners marked as cooked will be recorded here.</p>'}
      <button class="button button-secondary" type="button" data-action="clear-history" ${history.length ? '' : 'disabled'}>Clear cooking history</button>
    </section>
    <section class="settings-panel data-panel"><p class="eyebrow">YOUR DATA</p><h2>Export or restore</h2>
      <p>Plans, preferences, Favourites and history are saved in this browser only. Clearing browser data or uninstalling the app may remove them. Export a backup before moving to another device.</p>
      <div class="settings-actions"><button class="button button-secondary" type="button" data-action="export-data">${icon('Download',16)} Export household data</button>
        <label class="button button-secondary file-button">${icon('Upload',16)} Import backup<input id="import-file" type="file" accept="application/json,.json"></label>
        <button class="button button-danger" type="button" data-action="confirm-reset">${icon('Trash2',16)} Reset all household data</button></div>
      <p class="content-note">Aj Keya Pakay v1 · Local-first storage · No account or cloud sync.</p>
    </section>`;
};

export const renderScreen = (ctx) => {
  const renderers = {
    tonight: renderTonight,
    explore: renderExplore,
    meals: renderMeals,
    meetha: renderMeetha,
    planner: renderPlanner,
    settings: renderSettings
  };
  return (renderers[ctx.state.page] || renderTonight)(ctx);
};
