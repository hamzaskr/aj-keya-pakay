import '@fontsource/noto-nastaliq-urdu/arabic-400.css';
import './styles.css';
import { registerSW } from 'virtual:pwa-register';
import { catalogue } from './data/catalogue.js';
import {
  clearCookingHistory, clearHouseholdData, getDataSnapshot, importHouseholdData,
  initializeDatabase, loadHouseholdData, markPlanCooked, markPlanSkipped,
  movePlanEntry, removePlanEntry, saveFeedback, savePlanEntry, savePlanWeek,
  savePreferences, toggleFavourite, validateImport
} from './database/db.js';
import { recommend } from './domain/recommendation.js';
import { generateWeek } from './domain/weekly-generator.js';
import { searchCatalogue } from './domain/search.js';
import { addDays, fromDateKey, startOfWeek, toDateKey } from './domain/date-utils.js';
import {
  formatDate, isHinglish, localizedItemText, normalizeLanguage, t, translatePhrase
} from './localization/strings.js';
import { emptyState, escapeHtml, foodTile, tags } from './ui/components.js';
import { icon } from './ui/icons.js';
import { renderScreen } from './ui/screens.js';

const app = document.querySelector('#app');
const mainRoutes = [
  ['tonight', 'navTonight', 'Sun'],
  ['explore', 'navBrowse', 'Search'],
  ['meals', 'navMeals', 'UtensilsCrossed'],
  ['planner', 'navPlanner', 'CalendarDays']
];
const isMainRouteActive = (route, page) => page === route || (route === 'explore' && page === 'meetha');

const state = {
  page: 'tonight',
  data: null,
  todayKey: '',
  mode: 'dish',
  suggestion: null,
  suggestionMessage: '',
  dinnerFilters: { dietary: [], categories: [], cuisines: [], quick: false, maxMinutes: null, minMinutes: null, effort: '', occasion: '', spice: '' },
  rejectedTonight: new Set(),
  shownSuggestions: new Set(),
  surpriseAnswers: null,
  surpriseQuestion: 0,
  surpriseShown: new Set(),
  surpriseResults: [],
  search: '',
  mealSearch: '',
  mealCategory: 'All',
  dessertSearch: '',
  dessertCategory: '',
  dessertCuisine: '',
  dessertOccasion: '',
  showDessertFavourites: false,
  exploreFilters: { category: '', cuisine: '', region: '', dietary: '', occasion: '', maxMinutes: '', effort: '', spice: '', favourites: false },
  sort: 'featured',
  weekOffset: 0,
  picker: { date: '', kind: 'dish', query: '' },
  pendingSelection: null,
  pendingImport: null,
  weekPreview: null,
  toastTimer: 0,
  updateReady: false,
  updateServiceWorker: null,
  get language() { return normalizeLanguage(this.data?.preferences.language); }
};

const dishesById = new Map(catalogue.dishes.map((item) => [item.id, item]));
const dessertsById = new Map(catalogue.desserts.map((item) => [item.id, item]));
const combinationsById = new Map(catalogue.combinations.map((item) => [item.id, item]));
let dialogTrigger = null;
let installPrompt = null;
let installDismissed = false;

const favouriteIds = (type) => new Set((state.data?.favourites || [])
  .filter((entry) => entry.type === type).map((entry) => entry.itemId));
const localizedTextNodes = new WeakMap();
const localizedAttributes = new WeakMap();

const localizeTextNode = (node) => {
  if (!node.nodeValue?.trim() || node.parentElement?.closest('svg,script,style,[data-locale-skip]')) return;
  let record = localizedTextNodes.get(node);
  if (!record) {
    record = { source: node.nodeValue, applied: null };
    localizedTextNodes.set(node, record);
  } else if (record.applied && node.nodeValue !== record.applied) {
    record.source = node.nodeValue;
    record.applied = null;
  } else if (!record.applied && node.nodeValue !== record.source) {
    record.source = node.nodeValue;
  }
  const leading = record.source.match(/^\s*/)?.[0] || '';
  const trailing = record.source.match(/\s*$/)?.[0] || '';
  const phrase = record.source.slice(leading.length, record.source.length - trailing.length || undefined);
  const translated = state.language === 'en' ? phrase : translatePhrase(phrase, state.language);
  const output = `${leading}${translated}${trailing}`;
  record.applied = output === record.source ? null : output;
  if (node.nodeValue !== output) node.nodeValue = output;
};

const localizeAttributes = (element) => {
  for (const attribute of ['aria-label', 'placeholder', 'title']) {
    if (!element.hasAttribute(attribute)) continue;
    let records = localizedAttributes.get(element);
    if (!records) {
      records = new Map();
      localizedAttributes.set(element, records);
    }
    let record = records.get(attribute);
    const current = element.getAttribute(attribute);
    if (!record) {
      record = { source: current, applied: null };
      records.set(attribute, record);
    } else if (record.applied && current !== record.applied) {
      record.source = current;
      record.applied = null;
    } else if (!record.applied && current !== record.source) {
      record.source = current;
    }
    const translated = state.language === 'en'
      ? record.source
      : translatePhrase(record.source, state.language);
    record.applied = translated === record.source ? null : translated;
    if (current !== translated) element.setAttribute(attribute, translated);
  }
};

const localizeSubtree = (root) => {
  if (root.nodeType === Node.ELEMENT_NODE) {
    localizeAttributes(root);
    root.querySelectorAll('*').forEach(localizeAttributes);
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    localizeTextNode(node);
    node = walker.nextNode();
  }
};

const todayInTimezone = (timeZone) => {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date());
    const part = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${part.year}-${part.month}-${part.day}`;
  } catch (error) {
    console.warn('Invalid household timezone; using the device calendar.', error);
    return toDateKey(new Date());
  }
};

const routeFromHash = () => {
  const route = location.hash.replace(/^#\/?/, '').split('/')[0];
  return ['tonight', 'explore', 'meals', 'meetha', 'planner', 'settings'].includes(route)
    ? route
    : 'tonight';
};

const routeLink = (route, key, label, active = false, symbol = '', language = 'en') => `
  <a class="nav-link ${active ? 'is-active' : ''}" href="#/${route}" ${active ? 'aria-current="page"' : ''}>
    ${symbol ? icon(symbol, 19) : ''}<span data-locale-key="${key}" lang="${normalizeLanguage(language)}" dir="ltr">${escapeHtml(label)}</span>
  </a>`;

const shellMarkup = () => `
  <a class="skip-link" href="#main-content">Skip to main content</a>
  <div class="app-shell">
    <aside class="sidebar">
      <a class="brand" href="#/tonight">
        <span class="brand-mark" aria-hidden="true">${icon('CookingPot', 22)}</span><span><strong>Aj Keya Pakay</strong><small>Dinner, decided.</small></span>
      </a>
      <p class="sidebar-label">YOUR KITCHEN</p>
      <nav class="primary-nav" aria-label="Main navigation">
        ${mainRoutes.map(([route, key, symbol]) => routeLink(route, key, t(key, state.data?.preferences.language || 'en'), isMainRouteActive(route, state.page), symbol, state.data?.preferences.language || 'en')).join('')}
      </nav>
      <div class="sidebar-note"><span aria-hidden="true">✦</span><p>A little help with the dinner decision.</p><button class="text-button" type="button" data-action="surprise"><span data-locale-key="surprise">${t('surprise', state.data?.preferences.language || 'en')}</span> ${icon('ArrowRight', 15)}</button></div>
      <a class="settings-link ${state.page === 'settings' ? 'is-active' : ''}" href="#/settings">${icon('Settings2', 18)}<span data-locale-key="settings" lang="${state.language}" dir="ltr">${t('settings', state.language)}</span></a>
    </aside>
    <div class="main-column">
      <header class="topbar">
        <a class="mobile-brand" href="#/tonight"><span class="brand-mark" aria-hidden="true">${icon('CookingPot', 18)}</span><strong>Aj Keya Pakay</strong></a>
        <p class="breadcrumb"><span>YOUR KITCHEN</span><span aria-hidden="true">/</span><span id="current-route-label"></span></p>
        <div class="topbar-actions">
          <button class="icon-button" type="button" data-action="focus-search" data-locale-aria="searchDishes" aria-label="Search dishes">${icon('Search', 18)}</button>
          <a class="icon-button" href="#/settings" data-locale-aria="settings" aria-label="${t('settings', state.data?.preferences.language || 'en')}">${icon('Settings2', 18)}</a>
        </div>
      </header>
      <main id="main-content" tabindex="-1"><div id="page-content" class="page-content"></div></main>
      <nav class="mobile-nav" aria-label="Main navigation">
        ${mainRoutes.map(([route, key, symbol]) => routeLink(route, key, t(key, state.data?.preferences.language || 'en'), isMainRouteActive(route, state.page), symbol, state.data?.preferences.language || 'en')).join('')}
      </nav>
    </div>
    <dialog id="app-dialog" aria-label="Aj Keya Pakay dialog"></dialog>
    <div id="toast" class="toast-region" role="status" aria-live="polite" aria-atomic="true"></div>
    <div id="alert" class="sr-only" role="alert" aria-live="assertive"></div>
    <div id="update-banner" class="update-banner" hidden><span>A new version is ready.</span><button class="button button-secondary" type="button" data-action="update-app">Update now</button><button class="icon-button" type="button" data-action="dismiss-update" aria-label="Dismiss update notice">${icon('X', 16)}</button></div>
    <div id="install-banner" class="install-banner" hidden><span>Install Aj Keya Pakay for easy access.</span><button class="button button-secondary" type="button" data-action="install-app">Install</button><button class="icon-button" type="button" data-action="dismiss-install" aria-label="Dismiss installation prompt">${icon('X', 16)}</button></div>
  </div>`;

const dateLabel = (key, options = { weekday: 'long', month: 'long', day: 'numeric' }) =>
  formatDate(key, state.language, options);

const applyTheme = () => {
  const selected = state.data?.preferences.theme || 'system';
  const systemDark = matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = selected === 'system' ? (systemDark ? 'dark' : 'light') : selected;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#1f2923' : '#f7f3e9');
};

const applyLanguage = () => {
  const language = state.language;
  document.documentElement.lang = language;
  document.documentElement.dir = 'ltr';
};

const planLabel = (entry) => {
  const item = entry.kind === 'combo'
    ? combinationsById.get(entry.itemId)
    : dishesById.get(entry.itemId);
  return localizedItemText(item, 'name', state.language) || 'Unavailable dinner';
};
const componentLabel = (component) =>
  localizedItemText(dishesById.get(component.dishId), 'name', state.language) ||
  translatePhrase(component.label, state.language);

const itemForEntry = (entry) => entry.kind === 'combo'
  ? combinationsById.get(entry.itemId)
  : dishesById.get(entry.itemId);

const getRecommendationCandidates = () => state.mode === 'combo'
  ? catalogue.combinations.filter((item) => item.isActive !== false)
  : catalogue.dishes.filter((item) => item.mealRole !== 'side' && item.isActive !== false);

const currentDateFeedback = () => new Set((state.data?.feedback || [])
  .filter((item) => item.date === state.todayKey && item.type === 'not-tonight')
  .map((item) => item.itemId));

const getRecommendation = (excludeShown = false) => {
  const date = state.todayKey;
  const preferences = state.data.preferences;
  const filters = {
    ...state.dinnerFilters,
    mode: state.mode,
    dietary: [...new Set([...(preferences.dietaryRestrictions || []), ...(state.dinnerFilters.dietary || [])])]
  };
  const rejected = new Set([...state.rejectedTonight, ...currentDateFeedback()]);
  if (excludeShown) for (const id of state.shownSuggestions) rejected.add(id);
  const results = recommend({
    candidates: getRecommendationCandidates(),
    dishes: catalogue.dishes,
    combinations: catalogue.combinations,
    filters,
    preferences,
    favourites: (state.data.favourites || []).map((item) => item.itemId),
    history: state.data.history,
    plan: state.data.plans,
    date,
    rejectedIds: [...rejected],
    count: 1
  });
  state.suggestion = results[0] || null;
  state.suggestionMessage = state.suggestion ? '' : 'No dinner fits these filters yet. Clear optional filters to see more choices.';
  if (state.suggestion) state.shownSuggestions.add(state.suggestion.item.id);
};

const contextForScreen = () => ({
  state,
  data: state.data,
  todayKey: state.todayKey,
  todayPlan: state.data.plans[state.todayKey],
  suggestion: state.suggestion,
  dishesById,
  dessertsById,
  combinationsById,
  search: searchCatalogue,
  planLabel,
  itemForEntry,
  favoriteMarkup: (type, id, label, active) => {
    const key = type === 'combo' ? 'combo' : type;
    return `<button class="icon-button favourite-button ${active ? 'is-favourite' : ''}" type="button" data-action="toggle-favourite" data-type="${key}" data-id="${escapeHtml(id)}" aria-label="${t(active ? 'saved' : 'save', state.language)}: ${escapeHtml(label)}" aria-pressed="${active}">${icon('Heart', 19)}</button>`;
  }
});

const routeLabel = () => {
  const route = mainRoutes.find(([route]) => route === (state.page === 'meetha' ? 'explore' : state.page));
  return route ? t(route[1], state.data.preferences.language) : t('settings', state.data.preferences.language);
};

const renderPage = () => {
  if (!state.data) return;
  state.page = routeFromHash();
  applyTheme();
  applyLanguage();
  const page = document.querySelector('#page-content');
  if (!page) return;
  const routeLabelNode = document.querySelector('#current-route-label');
  routeLabelNode.textContent = routeLabel();
  routeLabelNode.lang = state.language;
  routeLabelNode.dir = 'ltr';
  page.innerHTML = renderScreen(contextForScreen());
  document.querySelectorAll('[data-locale-key]').forEach((node) => {
    node.textContent = t(node.dataset.localeKey, state.language);
    node.lang = state.language;
    node.dir = 'ltr';
  });
  document.querySelectorAll('[data-locale-aria]').forEach((node) => {
    node.setAttribute('aria-label', t(node.dataset.localeAria, state.language));
  });
  document.querySelectorAll('.primary-nav .nav-link,.mobile-nav .nav-link').forEach((link) => {
    const active = isMainRouteActive(link.getAttribute('href').slice(2), state.page);
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  localizeSubtree(app);
};

const showMessage = (message, isError = false) => {
  const node = document.querySelector(isError ? '#alert' : '#toast');
  if (!node) return;
  node.textContent = translatePhrase(message, state.language);
  if (!isError) {
    clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => { node.textContent = ''; }, 3500);
  }
};

const showCriticalError = (error) => {
  console.error('Application initialisation failed.', error);
  app.innerHTML = `<main class="fatal-state"><div><p class="eyebrow">AJ KEYA PAKAY</p><h1>Unable to open your household data</h1><p>The local database could not be opened. Your stored data has not been reset. Reload the page or export/restore a backup if this continues.</p><button class="button button-primary" type="button" onclick="location.reload()">Try again</button></div></main>`;
};

const handleFoodImageLoad = (event) => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !image.classList.contains('food-photo')) return;
  image.closest('.food-tile')?.classList.add('has-photo');
};

const handleFoodImageError = (event) => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !image.classList.contains('food-photo')) return;
  if (image.dataset.fallbackSrc) {
    image.src = image.dataset.fallbackSrc;
    delete image.dataset.fallbackSrc;
    return;
  }
  const tile = image.closest('.food-tile');
  image.remove();
  if (!tile) return;
  tile.classList.add('image-unavailable');
  const message = tile.querySelector('.food-photo-fallback');
  if (message) {
    message.textContent = translatePhrase('Photo unavailable', state.language);
    message.hidden = false;
  }
};

const refreshData = async () => {
  state.data = await loadHouseholdData();
  state.todayKey = todayInTimezone(state.data.preferences.timezone);
  state.mode = state.data.preferences.recommendationMode;
  if (!state.suggestion || state.page === 'tonight') getRecommendation();
  renderPage();
};

const openDialog = (content, extraClass = '') => {
  const dialog = document.querySelector('#app-dialog');
  if (dialog.open) dialog.close();
  dialogTrigger = document.activeElement;
  dialog.className = extraClass;
  dialog.innerHTML = `<div class="dialog-frame"><div class="dialog-content">${content}</div></div>`;
  localizeSubtree(dialog);
  dialog.showModal();
  dialog.querySelector('[data-autofocus]')?.focus({ preventScroll: true });
  if (!dialog.querySelector('[data-autofocus]')) dialog.querySelector('button, input, select')?.focus({ preventScroll: true });
};

const closeDialog = () => {
  const dialog = document.querySelector('#app-dialog');
  if (dialog?.open) dialog.close();
};

document.querySelector('#app-dialog')?.addEventListener('close', () => {
  if (dialogTrigger?.isConnected) dialogTrigger.focus({ preventScroll: true });
});

const dialogHeader = (title, subtitle = '') => `
  <header class="dialog-header"><div><p class="eyebrow">AJ KEYA PAKAY</p><h2>${escapeHtml(title)}</h2>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}</div>
    <button class="icon-button" type="button" data-action="close-dialog" aria-label="Close dialog">${icon('X', 18)}</button></header>`;

const optionMarkup = (options, selected = '', label = '') => `
  ${label ? `<option value="">${escapeHtml(label)}</option>` : ''}
  ${options.map((value) => `<option value="${escapeHtml(value)}" ${selected === value ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('')}`;

const listSelectable = (items, type) => items.map((item) => {
  const name = localizedItemText(item, 'name', state.language);
  return `
    <button class="picker-result" type="button" data-action="pick-item" data-id="${escapeHtml(item.id)}" data-kind="${type}" aria-label="Choose ${escapeHtml(name)}">
      ${foodTile(item, 'picker-art')}<span><strong>${escapeHtml(name)}</strong><small>${escapeHtml(translatePhrase(item.cuisine || item.category || 'Dinner idea', state.language))}${item.cookingTimeMinutes != null ? ` · ${state.language === 'en' ? `About ${item.cookingTimeMinutes} min` : `Takreeban ${item.cookingTimeMinutes} minute`}` : ''}</small></span>
      ${icon('Plus', 18)}
    </button>`;
}).join('');

const selectDateDialog = (itemId, kind, fromSurprise = false) => {
  const start = addDays(startOfWeek(fromDateKey(state.todayKey)), state.weekOffset * 7);
  const dates = Array.from({ length: 7 }, (_, index) => toDateKey(addDays(start, index)));
  openDialog(`${dialogHeader('Add dinner to your week', 'Choose a day. Existing plans will be protected unless you confirm a replacement.')}
    <div class="date-picker-list">${dates.map((date) => {
    const current = state.data.plans[date];
    return `<button class="date-choice" type="button" data-action="select-plan-date" data-date="${date}" data-id="${escapeHtml(itemId)}" data-kind="${kind}" data-from-surprise="${fromSurprise}">
        <span><strong>${escapeHtml(dateLabel(date, { weekday: 'long', month: 'short', day: 'numeric' }))}</strong><small>${current ? `Planned: ${escapeHtml(planLabel(current))}` : 'Open evening'}</small></span>${icon('ChevronRight', 17)}</button>`;
  }).join('')}</div>`);
};

const openPicker = (date, kind) => {
  state.picker = { date, kind, query: '' };
  renderPickerDialog();
};

const renderPickerDialog = () => {
  const picker = state.picker;
  const items = picker.kind === 'combo'
    ? searchCatalogue(catalogue.combinations, picker.query)
    : picker.kind === 'dessert'
      ? searchCatalogue(catalogue.desserts, picker.query)
      : searchCatalogue(catalogue.dishes.filter((dish) => dish.mealRole !== 'side'), picker.query);
  const typeLabel = picker.kind === 'combo' ? 'meal combination' : picker.kind === 'dessert' ? 'dessert' : 'dish';
  openDialog(`${dialogHeader(`Choose a ${typeLabel}`, dateLabel(picker.date, { weekday: 'long', month: 'long', day: 'numeric' }))}
    <label class="search-field picker-search">${icon('Search', 17)}<span class="sr-only">Search ${typeLabel}s</span>
      <input id="picker-search" type="search" value="${escapeHtml(picker.query)}" placeholder="Search by name, alias or cuisine" data-autofocus autocomplete="off"></label>
    <div id="picker-results" class="picker-results" aria-live="polite">${items.length ? listSelectable(items, picker.kind) : emptyState('No matching items', 'Try another search.')}</div>`);
};

const openDishDetails = (id) => {
  const dish = dishesById.get(id);
  if (!dish) return;
  const dishName = localizedItemText(dish, 'name', state.language);
  const saved = favouriteIds('dish').has(id);
  const disliked = state.data.preferences.dislikedDishIds?.includes(id) || false;
  openDialog(`${dialogHeader(dishName, `${translatePhrase(dish.cuisine, state.language)}${dish.region ? ` · ${translatePhrase(dish.region, state.language)}` : ''}`)}
    <div class="detail-layout">${foodTile(dish, 'detail-art')}
      <div class="detail-copy">
        ${!isHinglish(state.language) && dish.urdu ? `<p class="urdu-name" lang="ur" dir="rtl">${escapeHtml(dish.urdu)}</p>` : ''}
        <p>${escapeHtml(localizedItemText(dish, 'description', state.language) || 'Dish information for your household menu.')}</p>
        ${(dish.aliases?.length > 1 || dish.romanUrdu) ? `<p class="detail-aliases"><strong>Also known as:</strong> ${escapeHtml([dish.romanUrdu, ...(dish.aliases || []).filter((name) => name !== dish.name)].filter(Boolean).join(', '))}</p>` : ''}
        <dl class="detail-metadata">
          <div><dt>Category</dt><dd>${escapeHtml(dish.category)}</dd></div>
          <div><dt>Diet</dt><dd>${escapeHtml(dish.type || 'Not specified')}</dd></div>
          <div><dt>Estimated time</dt><dd>${dish.cookingTimeMinutes == null ? 'Not available' : `About ${dish.cookingTimeMinutes} minutes${dish.timeSource === 'estimate' ? ' (estimate)' : ''}`}</dd></div>
          <div><dt>Effort</dt><dd>${escapeHtml(dish.effort || 'Not specified')}</dd></div>
          <div><dt>Spice level</dt><dd>${escapeHtml(dish.spice || 'Not specified')}</dd></div>
        </dl>
        <div class="detail-tags">${tags(dish.occasions || [], state.language)}</div>
        <p class="content-note">Time and effort are estimates when provided and vary by household. This view does not include ingredients or instructions.</p>
        <div class="dialog-actions">
          <button class="button button-primary" type="button" data-action="choose-tonight" data-kind="dish" data-id="${escapeHtml(id)}">Choose for tonight ${icon('ArrowRight', 16)}</button>
          <button class="button button-secondary" type="button" data-action="choose-planner-date" data-kind="dish" data-id="${escapeHtml(id)}">Add to Planner</button>
          <button class="button button-secondary" type="button" data-action="toggle-favourite" data-type="dish" data-id="${escapeHtml(id)}">${icon('Heart', 16)} ${saved ? 'Remove from Favourites' : 'Add to Favourites'}</button>
          <button class="text-button" type="button" data-action="toggle-disliked" data-id="${escapeHtml(id)}">${disliked ? 'Allow in recommendations' : 'Permanently exclude from recommendations'}</button>
        </div>
      </div>
    </div>`, 'dialog-wide');
};

const openDessertDetails = (id) => {
  const dessert = dessertsById.get(id);
  if (!dessert) return;
  const dessertName = localizedItemText(dessert, 'name', state.language);
  const saved = favouriteIds('dessert').has(id);
  openDialog(`${dialogHeader(dessertName, `${translatePhrase(dessert.cuisine, state.language)} · ${translatePhrase(dessert.category, state.language)}`)}
    <div class="detail-layout">${foodTile(dessert, 'detail-art')}
      <div class="detail-copy">${!isHinglish(state.language) && dessert.urdu ? `<p class="urdu-name" lang="ur" dir="rtl">${escapeHtml(dessert.urdu)}</p>` : ''}
        <p>${escapeHtml(localizedItemText(dessert, 'description', state.language) || 'A sweet idea for your household table.')}</p>
        <p class="detail-aliases"><strong>Occasions:</strong> ${escapeHtml((dessert.occasions || []).join(', ') || 'Any occasion')}</p>
        <p class="content-note">Desserts are optional and can be added to an existing dinner plan. No recipe instructions are included.</p>
        <div class="dialog-actions">
          <button class="button button-primary" type="button" data-action="choose-dessert-date" data-id="${escapeHtml(id)}">Add to a dinner</button>
          <button class="button button-secondary" type="button" data-action="toggle-favourite" data-type="dessert" data-id="${escapeHtml(id)}">${icon('Heart', 16)} ${saved ? 'Remove from Favourites' : 'Add to Favourites'}</button>
        </div>
      </div>
    </div>`, 'dialog-wide');
};

const openCombinationDetails = (id) => {
  const combination = combinationsById.get(id);
  if (!combination) return;
  const combinationName = localizedItemText(combination, 'name', state.language);
  const combinationSubtitle = localizedItemText(combination, 'subtitle', state.language);
  const main = dishesById.get(combination.mainDishId || combination.main);
  const saved = favouriteIds('combo').has(id);
  const overrides = state.comboOverrides?.[id] || {};
  const components = (combination.components || []).map((component, index) => {
    const replacement = overrides[index];
    return { ...component, dishId: replacement?.dishId || component.dishId, label: replacement?.label || component.label, index };
  });
  openDialog(`${dialogHeader(combinationName, `${translatePhrase(combination.cuisine, state.language)} · ${combinationSubtitle || 'A curated complete dinner'}`)}
    <div class="detail-layout">${foodTile(combination, 'detail-art')}
      <div class="detail-copy"><p>${escapeHtml(localizedItemText(combination, 'description', state.language) || combinationSubtitle || 'A curated combination for a complete family dinner.')}</p>
        <section class="meal-components"><h3>This dinner includes</h3>
          <div class="meal-component"><span class="component-icon">${escapeHtml(main?.emoji || '🍽️')}</span><span><strong>${escapeHtml(localizedItemText(main, 'name', state.language) || 'Main dish')}</strong><small>Main dish</small></span>
            ${main ? `<button class="text-button" type="button" data-action="open-dish" data-id="${escapeHtml(main.id)}">Dish details</button>` : ''}</div>
          ${components.map((component) => `<div class="meal-component"><span class="component-icon">🥗</span><span><strong>${escapeHtml(componentLabel(component))}</strong><small>${escapeHtml(translatePhrase(component.role || 'Accompaniment', state.language))}</small></span>
            <button class="text-button" type="button" data-action="replace-component" data-combination="${escapeHtml(id)}" data-index="${component.index}">Replace</button></div>`).join('')}
        </section>
        <div class="detail-tags">${tags(combination.occasion || [], state.language)}</div>
        <p class="content-note">Curated meal combinations are templates. Replacing an accompaniment changes only your saved dinner, not this catalogue meal.</p>
        <div class="dialog-actions">
          <button class="button button-primary" type="button" data-action="choose-tonight" data-kind="combo" data-id="${escapeHtml(id)}">Choose this dinner ${icon('ArrowRight', 16)}</button>
          <button class="button button-secondary" type="button" data-action="choose-planner-date" data-kind="combo" data-id="${escapeHtml(id)}">Add to Planner</button>
          <button class="button button-secondary" type="button" data-action="toggle-favourite" data-type="combo" data-id="${escapeHtml(id)}">${icon('Heart', 16)} ${saved ? 'Remove from Favourites' : 'Add to Favourites'}</button>
        </div>
      </div>
    </div>`, 'dialog-wide');
};

const openReplaceComponent = (combinationId, index) => {
  const combination = combinationsById.get(combinationId);
  if (!combination) return;
  const options = catalogue.dishes.filter((dish) => dish.mealRole === 'side' && dish.isActive !== false);
  openDialog(`${dialogHeader('Replace an accompaniment', 'This changes the dinner you choose, not the curated catalogue combination.')}
    <div class="picker-results">${options.map((dish) => `<button class="picker-result" type="button" data-action="select-component" data-combination="${escapeHtml(combinationId)}" data-index="${index}" data-id="${escapeHtml(dish.id)}">
      ${foodTile(dish, 'picker-art')}<span><strong>${escapeHtml(localizedItemText(dish, 'name', state.language))}</strong><small>${escapeHtml(translatePhrase(dish.category, state.language))}</small></span>${icon('ArrowRight', 17)}</button>`).join('')}</div>
    <button class="text-button" type="button" data-action="open-combination" data-id="${escapeHtml(combinationId)}">Keep the original accompaniment</button>`);
};

const openDayDialog = (date) => {
  const entry = state.data.plans[date];
  const item = entry && itemForEntry(entry);
  const dessert = entry?.dessertId && dessertsById.get(entry.dessertId);
  openDialog(`${dialogHeader(dateLabel(date, { weekday: 'long', month: 'long', day: 'numeric' }), item ? 'Edit the planned dinner. Changes are saved on this device.' : 'Choose a dish or complete meal for this evening.')}
    ${entry ? `<div class="current-plan-summary">${foodTile(item, 'summary-art')}<div><strong>${escapeHtml(planLabel(entry))}</strong><small>${translatePhrase(entry.kind === 'combo' ? 'Complete dinner' : 'Main dish', state.language)} · ${translatePhrase(entry.status === 'cooked' ? 'Cooked' : entry.status === 'skipped' ? 'Skipped' : 'Planned', state.language)}</small>${dessert ? `<small>${translatePhrase('Meetha', state.language)}: ${escapeHtml(localizedItemText(dessert, 'name', state.language))}</small>` : ''}</div></div>` : ''}
    <div class="dialog-section">
      <h3>${entry ? 'Change dinner' : 'Plan a dinner'}</h3>
      <div class="dialog-actions">
        <button class="button button-secondary" type="button" data-action="open-picker" data-date="${date}" data-kind="dish">${icon('CookingPot', 16)} Choose a dish</button>
        <button class="button button-secondary" type="button" data-action="open-picker" data-date="${date}" data-kind="combo">${icon('UtensilsCrossed', 16)} Choose a complete meal</button>
      </div>
    </div>
    ${entry ? `<div class="dialog-section"><h3>For this dinner</h3><div class="dialog-actions">
      <button class="button button-secondary" type="button" data-action="open-picker" data-date="${date}" data-kind="dessert">${icon('CakeSlice', 16)} ${dessert ? 'Change dessert' : 'Add optional dessert'}</button>
      ${dessert ? `<button class="text-button" type="button" data-action="remove-dessert" data-date="${date}">Remove dessert</button>` : ''}
      <button class="button button-secondary" type="button" data-action="toggle-lock" data-date="${date}">${icon('LockKeyhole', 16)} ${entry.locked ? 'Unlock day' : 'Lock day'}</button>
      <button class="button button-secondary" type="button" data-action="mark-cooked" data-date="${date}" ${entry.status === 'cooked' ? 'disabled' : ''}>${icon('Check', 16)} Mark as cooked</button>
      <button class="button button-secondary" type="button" data-action="mark-skipped" data-date="${date}" ${entry.status === 'skipped' ? 'disabled' : ''}>Mark as skipped</button>
    </div></div>
    <div class="dialog-section"><h3>Move or copy</h3>
      <div class="dialog-actions">
        <button class="button button-secondary" type="button" data-action="open-move" data-date="${date}" data-move-action="move">${icon('MoveRight', 16)} Move dinner</button>
        <button class="button button-secondary" type="button" data-action="open-move" data-date="${date}" data-move-action="copy">${icon('Copy', 16)} Copy dinner</button>
        <button class="button button-secondary" type="button" data-action="open-move" data-date="${date}" data-move-action="swap">${icon('RotateCcw', 16)} Swap dinners</button>
      </div>
    </div>
    <div class="dialog-section"><button class="button button-danger" type="button" data-action="clear-plan" data-date="${date}">${icon('Trash2', 16)} Remove dinner from this day</button></div>` : ''}
  `, 'dialog-wide');
};

const openDinnerFilters = () => {
  const allCategories = [...new Set(catalogue.dishes.filter((dish) => dish.mealRole !== 'side').map((dish) => dish.category))].sort();
  const cuisines = [...new Set(catalogue.dishes.map((dish) => dish.cuisine))].sort();
  const occasions = [...new Set(catalogue.dishes.flatMap((dish) => dish.occasions || []))].sort();
  const filters = state.dinnerFilters;
  openDialog(`${dialogHeader('More dinner filters', 'Only dishes that meet your household restrictions will be suggested.')}
    <form id="dinner-filter-form" class="filter-form">
      <label class="select-label">Cuisine<select name="cuisine">${optionMarkup(cuisines, filters.cuisines?.[0] || '', 'Any cuisine')}</select></label>
      <label class="select-label">Category<select name="category">${optionMarkup(allCategories, filters.categories?.[0] || '', 'Any category')}</select></label>
      <label class="select-label">Occasion<select name="occasion">${optionMarkup(occasions, filters.occasion, 'Any occasion')}</select></label>
      <label class="select-label">Cooking time<select name="time">
        <option value="" ${filters.maxMinutes == null ? 'selected' : ''}>Any duration</option>
        <option value="30" ${filters.maxMinutes === 30 ? 'selected' : ''}>Under 30 minutes</option>
        <option value="45" ${filters.maxMinutes === 45 && filters.minMinutes == null ? 'selected' : ''}>30–45 minutes</option>
        <option value="60" ${filters.maxMinutes === 60 && filters.minMinutes === 45 ? 'selected' : ''}>45–60 minutes</option>
        <option value="over60" ${filters.minMinutes === 60 ? 'selected' : ''}>More than 60 minutes</option>
      </select></label>
      <label class="select-label">Cooking effort<select name="effort">${optionMarkup(['Easy','Medium','High'], filters.effort, 'Any effort')}</select></label>
      <label class="select-label">Spice level<select name="spice">${optionMarkup(['Mild','Medium','Hot'], filters.spice, 'Any spice level')}</select></label>
      <div class="dialog-actions"><button class="button button-secondary" type="button" data-action="clear-dinner-filters">Clear optional filters</button><button class="button button-primary" type="submit">Apply filters</button></div>
    </form>`);
};

const openExploreFilters = () => {
  const filters = state.exploreFilters;
  const categories = [...new Set(catalogue.dishes.map((dish) => dish.category))].sort();
  const cuisines = [...new Set(catalogue.dishes.map((dish) => dish.cuisine))].sort();
  const regions = [...new Set(catalogue.dishes.map((dish) => dish.region).filter(Boolean))].sort();
  const occasions = [...new Set(catalogue.dishes.flatMap((dish) => dish.occasions || []))].sort();
  openDialog(`${dialogHeader('Filter dishes', 'Narrow the catalogue by category, cuisine or more.')}
    <form id="explore-filter-form" class="filter-form">
      <label class="select-label">Cuisine<select name="cuisine">${optionMarkup(cuisines, filters.cuisine, 'All cuisines')}</select></label>
      <label class="select-label">Category<select name="category">${optionMarkup(categories, filters.category, 'All categories')}</select></label>
      <label class="select-label">Region<select name="region">${optionMarkup(regions, filters.region, 'All regions')}</select></label>
      <label class="select-label">Diet<select name="dietary">${optionMarkup(['vegetarian','non-vegetarian'], filters.dietary, 'Any diet')}</select></label>
      <label class="select-label">Occasion<select name="occasion">${optionMarkup(occasions, filters.occasion, 'Any occasion')}</select></label>
      <label class="select-label">Maximum estimated time<select name="maxMinutes">${optionMarkup(['30','45','60'], filters.maxMinutes, 'Any duration')}</select></label>
      <label class="select-label">Effort<select name="effort">${optionMarkup(['Easy','Medium','High'], filters.effort, 'Any effort')}</select></label>
      <label class="select-label">Spice level<select name="spice">${optionMarkup(['Mild','Medium','Hot'], filters.spice, 'Any spice level')}</select></label>
      <label class="check-option"><input name="favourites" type="checkbox" ${filters.favourites ? 'checked' : ''}><span>Favourites only</span></label>
      <div class="dialog-actions"><button class="button button-secondary" type="button" data-action="clear-explore-filters">Clear all filters</button><button class="button button-primary" type="submit">Apply filters</button></div>
    </form>`, 'filter-dialog');
};

const openDessertFilters = () => {
  const categories = [...new Set(catalogue.desserts.map((dessert) => dessert.category))].sort();
  const cuisines = [...new Set(catalogue.desserts.map((dessert) => dessert.cuisine))].sort();
  const occasions = [...new Set(catalogue.desserts.flatMap((dessert) => dessert.occasions || []))].sort();
  openDialog(`${dialogHeader('Filter Meetha', 'Narrow desserts by category, cuisine or occasion.')}
    <form id="dessert-filter-form" class="filter-form">
      <label class="select-label">Category<select name="category">${optionMarkup(categories, state.dessertCategory, 'All categories')}</select></label>
      <label class="select-label">Cuisine<select name="cuisine">${optionMarkup(cuisines, state.dessertCuisine, 'All cuisines')}</select></label>
      <label class="select-label">Occasion<select name="occasion">${optionMarkup(occasions, state.dessertOccasion, 'Any occasion')}</select></label>
      <label class="check-option"><input name="favourites" type="checkbox" ${state.showDessertFavourites ? 'checked' : ''}><span>Favourites only</span></label>
      <div class="dialog-actions"><button class="button button-secondary" type="button" data-action="clear-dessert-filters">Clear all filters</button><button class="button button-primary" type="submit">Apply filters</button></div>
    </form>`, 'filter-dialog');
};

const questionOptions = {
  occasion: [
    ['Everyday / Normal Day','Everyday / Normal Day'],
    ['Family Dinner','Family Dinner'],
    ['Guests Coming Over','Guests Coming Over'],
    ['Wedding / Shadi','Wedding / Shadi'],
    ['Mehndi','Mehndi'],
    ['Eid','Eid'],
    ['Ramadan / Iftar','Ramadan / Iftar'],
    ['Special Celebration','Special Celebration'],
    ['Other / General Occasion','Other / General Occasion']
  ],
  dietary: [['Vegetarian Only','Vegetarian Only'],['Non-Vegetarian Only','Non-Vegetarian Only'],['No Preference','No Preference']],
  protein: [['Chicken','Chicken'],['Beef','Beef'],['Mutton','Mutton'],['Fish and Seafood','Fish and Seafood'],['Any Meat','Any Meat']],
  cuisine: [
    ['Pakistani','Pakistani'],['Sindhi','Sindhi'],['Punjabi','Punjabi'],
    ['Indian / South Asian','Indian / South Asian'],['Chinese','Chinese'],
    ['Thai','Thai'],['Japanese','Japanese'],['Korean','Korean'],
    ['Other Asian','Other Asian'],['No Preference','No Preference']
  ],
  style: [
    ['Simple and Everyday','Simple and Everyday'],['Quick and Easy','Quick and Easy'],
    ['Traditional and Festive','Traditional and Festive'],['Something Special','Something Special'],
    ['Elaborate / Feast-style','Elaborate / Feast-style'],['No Preference','No Preference']
  ]
};

const questionnaireSequence = () => [
  'occasion', 'dietary',
  ...(state.surpriseAnswers?.dietary === 'Non-Vegetarian Only' ? ['protein'] : []),
  'cuisine', 'style', 'count'
];

const questionCopy = {
  occasion: ['What is the occasion?', 'Wedding, Mehndi, Eid and Ramadan are treated as different occasions.'],
  dietary: ['What kind of food are you looking for?', 'A vegetarian-only choice is always a hard restriction.'],
  protein: ['Which protein would you prefer?', 'Choose a refinement or keep any meat.'],
  cuisine: ['Which cuisines sound good?', 'Choose several, or skip this optional question.'],
  style: ['What sort of meal are you looking for?', 'We use effort and time estimates only when they are available.'],
  count: ['How many ideas would you like?', 'We will return up to the number you request, without relaxing your required filters.']
};

const answerForQuestion = (key) => {
  if (key === 'count') return state.surpriseAnswers.count;
  return state.surpriseAnswers[key];
};

const isQuestionSelected = (key, value) => key === 'cuisine'
  ? state.surpriseAnswers.cuisines.includes(value)
  : String(answerForQuestion(key)) === String(value);

const renderSurpriseQuestion = () => {
  const sequence = questionnaireSequence();
  const key = state.surpriseQuestion;
  const index = sequence.indexOf(key);
  if (index < 0) state.surpriseQuestion = 'occasion';
  const activeKey = index < 0 ? 'occasion' : key;
  const [title, subtitle] = questionCopy[activeKey];
  const options = activeKey === 'count'
    ? [['2','Two suggestions'],['3','Three suggestions'],['4','Four suggestions'],['5','Five suggestions']]
    : questionOptions[activeKey];
  const optional = ['cuisine', 'style'].includes(activeKey);
  const progress = activeKey === 'count' ? sequence.length : index + 1;
  const stepCount = sequence.length;
  openDialog(`${dialogHeader('Surprise Me', 'Guided dish suggestions')}
    <div class="wizard-progress" role="progressbar" aria-valuemin="1" aria-valuemax="${stepCount}" aria-valuenow="${progress}" aria-label="Question ${progress} of ${stepCount}"><span style="width:${Math.min(100, progress / stepCount * 100)}%"></span></div>
    <section class="wizard-question">
      <p class="eyebrow">QUESTION ${progress} OF ${stepCount}</p><h3>${title}</h3><p>${subtitle}</p>
      <div class="wizard-choices ${activeKey === 'cuisine' ? 'wizard-multi' : ''}">
        ${options.map(([value, label]) => {
    const stored = activeKey === 'count' ? String(state.surpriseAnswers.count) : value;
    return `<button type="button" class="wizard-choice ${isQuestionSelected(activeKey, stored) ? 'is-selected' : ''}" data-action="answer-surprise" data-question="${activeKey}" data-value="${escapeHtml(stored)}" aria-pressed="${isQuestionSelected(activeKey, stored)}"><span>${escapeHtml(label)}</span>${isQuestionSelected(activeKey, stored) ? icon('Check', 18) : ''}</button>`;
  }).join('')}
      </div>
      <p id="wizard-error" class="field-error" hidden></p>
    </section>
    <footer class="wizard-footer">
      <button class="button button-secondary" type="button" data-action="back-surprise" ${activeKey === 'occasion' ? 'disabled' : ''}>${icon('ArrowLeft', 16)} Back</button>
      <div>${optional ? `<button class="text-button" type="button" data-action="skip-surprise" data-question="${activeKey}">Skip optional question</button>` : ''}
        <button class="button button-primary" type="button" data-action="next-surprise">${activeKey === 'count' ? `Find ${state.surpriseAnswers.count} ideas` : 'Continue'} ${icon('ArrowRight', 16)}</button></div>
    </footer>`, 'dialog-wide');
};

const openSurprise = () => {
  state.surpriseAnswers = {
    occasion: '',
    dietary: 'No Preference',
    protein: 'Any Meat',
    cuisines: [],
    style: 'No Preference',
    count: 3
  };
  state.surpriseQuestion = 'occasion';
  state.surpriseShown = new Set();
  state.surpriseResults = [];
  renderSurpriseQuestion();
};

const getSurpriseFilters = () => {
  const answers = state.surpriseAnswers;
  const occasionValue = {
    'Everyday / Normal Day': 'Everyday',
    'Family Dinner': 'Family dinner',
    'Guests Coming Over': 'Guests',
    'Wedding / Shadi': 'Wedding / Shadi',
    Mehndi: 'Mehndi',
    Eid: 'Eid',
    'Ramadan / Iftar': null,
    'Special Celebration': 'Special celebration',
    'Other / General Occasion': null
  }[answers.occasion];
  const cuisineMap = {
    Pakistani: ['Pakistani'],
    Sindhi: ['Sindhi'],
    Punjabi: ['Punjabi'],
    'Indian / South Asian': ['Indian', 'South Asian', 'Bangladeshi', 'Sri Lankan'],
    Chinese: ['Chinese', 'Chinese-inspired'],
    Thai: ['Thai'],
    Japanese: ['Japanese'],
    Korean: ['Korean'],
    'Other Asian': ['Indonesian', 'Malaysian', 'Asian']
  };
  const cuisines = answers.cuisines.flatMap((cuisine) => cuisineMap[cuisine] || []);
  const filters = {
    mode: 'dish',
    occasion: occasionValue || undefined,
    occasionAny: answers.occasion === 'Ramadan / Iftar' ? ['Ramadan', 'Iftar'] :
      answers.occasion === 'Other / General Occasion' ? ['Everyday', 'Family dinner', 'Guests'] : undefined,
    cuisineAny: cuisines.length ? cuisines : undefined,
    dietary: answers.dietary === 'Vegetarian Only' ? ['vegetarian'] :
      answers.dietary === 'Non-Vegetarian Only' ? ['non-vegetarian'] : [],
    proteins: answers.protein === 'Any Meat' || answers.dietary !== 'Non-Vegetarian Only' ? [] : [answers.protein],
    style: answers.style === 'Simple and Everyday' ? 'simple' :
      answers.style === 'Quick and Easy' ? 'quick' :
      answers.style === 'Traditional and Festive' ? 'festive' :
      answers.style === 'Something Special' ? 'special' :
      answers.style === 'Elaborate / Feast-style' ? 'feast' : undefined,
    quick: answers.style === 'Quick and Easy'
  };
  if (answers.style === 'Quick and Easy') filters.maxMinutes = 45;
  return Object.fromEntries(Object.entries(filters).filter(([, value]) =>
    value !== undefined && !(Array.isArray(value) && !value.length)));
};

const renderSurpriseResults = (broadened = false) => {
  const requested = Number(state.surpriseAnswers.count);
  const availableCount = state.surpriseResults.length;
  const results = state.surpriseResults;
  openDialog(`${dialogHeader('Your Surprise Me ideas', 'Selected for the occasion and preferences you chose.')}
    <div class="results-context"><strong>${escapeHtml(state.surpriseAnswers.occasion || 'General occasion')}</strong>
      <span>${escapeHtml(state.surpriseAnswers.dietary)} · ${escapeHtml(state.surpriseAnswers.cuisines.join(', ') || 'Any cuisine')} · ${escapeHtml(state.surpriseAnswers.style)}</span>
    </div>
    ${availableCount < requested && availableCount ? `<p class="inline-status status-warning">Only ${availableCount} eligible ${availableCount === 1 ? 'dish was' : 'dishes were'} available. Required occasion and dietary filters were kept.</p>` : ''}
    ${!availableCount ? emptyState('No dishes fit every required choice', 'Your occasion and dietary choices were kept. Broaden optional cuisine and meal style, or revise your answers.', 'broaden-surprise', 'Broaden cuisine and meal style') : ''}
    <div class="suggestion-results">${results.map(({ item, reasons }) => `<article class="result-row">
      ${foodTile(item, 'result-art')}<div><p class="eyebrow">${escapeHtml(translatePhrase(item.cuisine, state.language))} · ${escapeHtml(translatePhrase(item.category, state.language))}</p><h3>${escapeHtml(localizedItemText(item, 'name', state.language))}</h3>
        ${!isHinglish(state.language) && item.urdu ? `<p class="urdu-name" lang="ur" dir="rtl">${escapeHtml(item.urdu)}</p>` : ''}
        <p>${escapeHtml(localizedItemText(item, 'description', state.language) || 'A dinner idea for your household menu.')}</p>
        <div class="detail-tags">${tags(item.occasions?.slice(0, 3) || [], state.language)}</div>
        ${item.cookingTimeMinutes != null ? `<small>About ${item.cookingTimeMinutes} minutes (estimate) · ${escapeHtml(item.effort || 'Effort not specified')}</small>` : '<small>Cooking-time estimate not available</small>'}
        ${reasons?.length ? `<small class="recommendation-reason">${escapeHtml(translatePhrase(reasons[0], state.language))}</small>` : ''}
        <div class="row-actions"><button class="button button-primary" type="button" data-action="choose-tonight" data-kind="dish" data-id="${escapeHtml(item.id)}">Choose for tonight</button>
          <button class="button button-secondary" type="button" data-action="choose-planner-date" data-kind="dish" data-id="${escapeHtml(item.id)}">Add to Planner</button>
          <button class="button button-secondary" type="button" data-action="toggle-favourite" data-type="dish" data-id="${escapeHtml(item.id)}">${favouriteIds('dish').has(item.id) ? 'Remove from Favourites' : 'Add to Favourites'}</button>
          <button class="text-button" type="button" data-action="open-dish" data-id="${escapeHtml(item.id)}">Details</button></div>
      </div>
    </article>`).join('')}</div>
    <footer class="wizard-footer"><button class="button button-secondary" type="button" data-action="edit-surprise">Change answers</button>
      <span>${availableCount} of ${requested} requested ${availableCount === 1 ? 'idea' : 'ideas'}${broadened ? ' · optional filters broadened' : ''}</span>
      ${availableCount && availableCount < results.length ? '' : '<button class="button button-primary" type="button" data-action="another-surprise-batch">Generate another batch</button>'}</footer>`, 'dialog-wide');
};

const generateSurpriseResults = (broadened = false) => {
  if (broadened) {
    state.surpriseAnswers.cuisines = [];
    state.surpriseAnswers.style = 'No Preference';
  }
  const filters = getSurpriseFilters();
  const candidates = catalogue.dishes.filter((dish) => dish.mealRole !== 'side' && dish.isActive !== false);
  const results = recommend({
    candidates,
    dishes: catalogue.dishes,
    combinations: catalogue.combinations,
    filters,
    preferences: state.data.preferences,
    favourites: state.data.favourites.map((item) => item.itemId),
    history: state.data.history,
    plan: state.data.plans,
    date: state.todayKey,
    rejectedIds: [...state.surpriseShown, ...state.data.preferences.dislikedDishIds],
    count: Number(state.surpriseAnswers.count)
  });
  state.surpriseResults = results;
  for (const result of results) state.surpriseShown.add(result.item.id);
  renderSurpriseResults(broadened);
};

const openFavorites = () => {
  const items = state.data.favourites.map((entry) => {
    const item = entry.type === 'combo' ? combinationsById.get(entry.itemId) :
      entry.type === 'dessert' ? dessertsById.get(entry.itemId) : dishesById.get(entry.itemId);
    return item && { ...entry, item };
  }).filter(Boolean);
  openDialog(`${dialogHeader('Favourites', 'Saved dishes, meal combinations and desserts.')}
    ${items.length ? `<div class="favourite-list">${items.map(({ type, item }) => `<article class="favourite-row">${foodTile(item, 'favourite-art')}
      <div><p class="eyebrow">${translatePhrase(type === 'combo' ? 'MEAL' : type, state.language)}</p><strong>${escapeHtml(localizedItemText(item, 'name', state.language))}</strong></div>
      <button class="button button-secondary" type="button" data-action="${type === 'combo' ? 'open-combination' : type === 'dessert' ? 'open-dessert' : 'open-dish'}" data-id="${escapeHtml(item.id)}">View</button>
      <button class="icon-button" type="button" data-action="toggle-favourite" data-type="${type}" data-id="${escapeHtml(item.id)}" aria-label="Remove ${escapeHtml(localizedItemText(item, 'name', state.language))} from Favourites">${icon('X', 17)}</button>
      </article>`).join('')}</div>` : emptyState('No Favourites yet', 'Save a dish, dessert or meal combination to find it here.')}`, 'dialog-wide');
};

const openDessertSuggestion = () => {
  const candidates = catalogue.desserts.filter((item) => item.isActive !== false);
  const current = state.dessertSuggestionId;
  const remaining = candidates.filter((item) => item.id !== current);
  const list = remaining.length ? remaining : candidates;
  const selected = list[Math.floor(Math.random() * list.length)];
  state.dessertSuggestionId = selected?.id;
  if (!selected) return showMessage('No desserts are available.', true);
  openDialog(`${dialogHeader('A dessert suggestion', 'A sweet ending is always optional.')}
    <div class="detail-layout">${foodTile(selected, 'detail-art')}<div class="detail-copy"><p class="eyebrow">${escapeHtml(selected.cuisine)} · ${escapeHtml(selected.category)}</p>
      <h3>${escapeHtml(localizedItemText(selected, 'name', state.language))}</h3>${!isHinglish(state.language) && selected.urdu ? `<p class="urdu-name" lang="ur" dir="rtl">${escapeHtml(selected.urdu)}</p>` : ''}
      <p>${escapeHtml(localizedItemText(selected, 'description', state.language))}</p><p class="content-note">${escapeHtml((selected.occasions || []).map((occasion) => translatePhrase(occasion, state.language)).join(' · '))}</p>
      <div class="dialog-actions"><button class="button button-primary" type="button" data-action="choose-dessert-date" data-id="${escapeHtml(selected.id)}">Add to a dinner</button>
      <button class="button button-secondary" type="button" data-action="dessert-surprise">Suggest another</button>
      <button class="button button-secondary" type="button" data-action="toggle-favourite" data-type="dessert" data-id="${escapeHtml(selected.id)}">${icon('Heart', 16)} ${favouriteIds('dessert').has(selected.id) ? 'Remove from Favourites' : 'Add to Favourites'}</button></div></div></div>`, 'dialog-wide');
};

const generateWeekPreview = (replaceUnlocked = false) => {
  const weekStart = addDays(startOfWeek(fromDateKey(state.todayKey)), state.weekOffset * 7);
  state.weekPreview = generateWeek({
    weekStart,
    currentPlan: state.data.plans,
    dishes: catalogue.dishes,
    combinations: catalogue.combinations,
    preferences: state.data.preferences,
    favourites: state.data.favourites.map((item) => item.itemId),
    history: state.data.history,
    replaceUnlocked,
    replaceManual: replaceUnlocked
  });
  renderWeekPreview();
};

const renderWeekPreview = () => {
  if (!state.weekPreview) return;
  const keys = Array.from({ length: 7 }, (_, index) =>
    toDateKey(addDays(fromDateKey(state.weekPreview.weekStart), index)));
  const preview = state.weekPreview;
  const replacements = new Set(preview.replacedDates);
  openDialog(`${dialogHeader('Preview your week', 'Locked days always stay. Nothing changes until you confirm this preview.')}
    ${preview.replacedDates.length ? `<p class="inline-status status-warning">This preview would replace ${preview.replacedDates.length} existing ${preview.replacedDates.length === 1 ? 'plan' : 'plans'}.</p>` : '<p class="inline-status">By default, existing plans are kept and open evenings are filled.</p>'}
    <div class="preview-list">${keys.map((date) => {
    const entry = preview.days[date];
    const old = state.data.plans[date];
    return `<div class="preview-row"><span><strong>${escapeHtml(dateLabel(date, { weekday: 'short' }))}</strong><small>${escapeHtml(dateLabel(date, { month: 'short', day: 'numeric' }))}</small></span>
      <span>${entry ? escapeHtml(planLabel(entry)) : 'No eligible dinner'}</span>
      <span class="preview-status">${entry?.locked ? 'Locked' : replacements.has(date) ? 'Replace' : old ? 'Keep' : entry ? 'New idea' : 'Open'}</span></div>`;
  }).join('')}</div>
    <footer class="wizard-footer"><button class="button button-secondary" type="button" data-action="close-dialog">Cancel</button>
      <button class="button button-secondary" type="button" data-action="regenerate-week">Regenerate</button>
      ${!preview.replacedDates.length ? '<button class="text-button" type="button" data-action="preview-replace-unlocked">Preview replacing unlocked plans</button>' : ''}
      <button class="button button-primary" type="button" data-action="apply-week">${preview.replacedDates.length ? 'Replace and apply week' : 'Apply week'} ${icon('ArrowRight', 16)}</button></footer>`, 'dialog-wide');
};

const openMoveDialog = (date, action) => {
  const weekStart = startOfWeek(fromDateKey(date));
  const weekDates = Array.from({ length: 7 }, (_, index) => toDateKey(addDays(weekStart, index)));
  const targets = weekDates.filter((day) => day !== date &&
    (action !== 'swap' || state.data.plans[day]));
  const description = action === 'copy'
    ? 'The dessert is copied too; the new dinner starts as planned.'
    : 'Desserts and dinner status move with the planned entry.';
  openDialog(`${dialogHeader(action === 'swap' ? 'Swap dinners' : action === 'copy' ? 'Copy dinner' : 'Move dinner', description)}
    ${targets.length ? `<label class="select-label">Choose another day<select id="move-target">${targets.map((day) =>
    `<option value="${day}">${escapeHtml(dateLabel(day, { weekday: 'long', month: 'short', day: 'numeric' }))}${state.data.plans[day] ? ` · ${escapeHtml(planLabel(state.data.plans[day]))}` : ' · Open evening'}</option>`).join('')}</select></label>
      <div class="dialog-actions"><button class="button button-secondary" type="button" data-action="close-dialog">Cancel</button>
        <button class="button button-primary" type="button" data-action="confirm-move" data-date="${date}" data-move-action="${action}">${action === 'swap' ? 'Swap dinners' : action === 'copy' ? 'Copy dinner' : 'Move dinner'}</button></div>` :
      `${emptyState('No available day to swap', 'Choose another day that already has a planned dinner.')}<button class="button button-secondary" type="button" data-action="close-dialog">Close</button>`}`);
};

const confirmPlanSelection = (date, kind, id) => {
  const current = state.data.plans[date];
  const same = current?.kind === kind && current.itemId === id;
  if (!current || same) return commitPlanSelection(date, kind, id);
  state.pendingSelection = { date, kind, id };
  const oldName = planLabel(current);
  const newName = localizedItemText((kind === 'combo' ? combinationsById : dishesById).get(id), 'name', state.language) || 'Selected dinner';
  openDialog(`${dialogHeader('Replace this dinner?', `${dateLabel(date, { weekday: 'long', month: 'short', day: 'numeric' })} already has a plan.`)}
    <p class="replacement-copy"><strong>Current plan</strong><span>${escapeHtml(oldName)}</span></p>
    <p class="replacement-copy"><strong>New selection</strong><span>${escapeHtml(newName)}</span></p>
    <div class="dialog-actions"><button class="button button-secondary" type="button" data-action="cancel-selection">Keep current dinner</button><button class="button button-primary" type="button" data-action="confirm-selection">Replace dinner</button></div>`);
};

const commitPlanSelection = async (date, kind, id) => {
  const previous = state.data.plans[date];
  const customOverrides = kind === 'combo' ? state.comboOverrides?.[id] || {} : {};
  await savePlanEntry({
    date,
    kind,
    itemId: id,
    dessertId: previous?.dessertId || null,
    locked: previous?.locked || false,
    manual: true,
    status: 'planned',
    source: 'user',
    componentOverrides: customOverrides
  });
  if (date === state.todayKey) {
    await saveFeedback({ date, itemId: id, type: 'accepted' });
  }
  state.pendingSelection = null;
  closeDialog();
  await refreshData();
  showMessage('Dinner added to your plan. It has not been marked as cooked.');
};

const chooseDessertForDate = (dessertId) => {
  const dates = Object.keys(state.data.plans).sort().filter((date) => state.data.plans[date]);
  if (!dates.length) {
    showMessage('Plan a dinner first, then add an optional dessert.', true);
    openDayDialog(state.todayKey);
    return;
  }
  openDialog(`${dialogHeader('Add a dessert', 'Choose a planned dinner for this optional dessert.')}
    <div class="date-picker-list">${dates.map((date) => `<button class="date-choice" type="button" data-action="attach-dessert" data-date="${date}" data-id="${escapeHtml(dessertId)}">
      <span><strong>${escapeHtml(dateLabel(date, { weekday: 'long', month: 'short', day: 'numeric' }))}</strong><small>${escapeHtml(planLabel(state.data.plans[date]))}</small></span>${icon('ChevronRight', 17)}</button>`).join('')}</div>`);
};

const handleError = (error, action) => {
  console.error(`Unable to complete ${action}.`, error);
  const explanation = action.startsWith('save') || action.startsWith('import')
    ? ' Your previous data is unchanged.'
    : '';
  showMessage(`Unable to ${action}.${explanation} Try again.`, true);
};

const openConfirmation = (title, description, confirmLabel, action) => {
  openDialog(`${dialogHeader(title, description)}
    <div class="dialog-actions"><button class="button button-secondary" type="button" data-action="close-dialog">Cancel</button>
      <button class="button button-danger" type="button" data-action="${action}">${escapeHtml(confirmLabel)}</button></div>`);
};

const refreshPickerResults = () => {
  const { kind, query } = state.picker;
  const items = kind === 'combo'
    ? searchCatalogue(catalogue.combinations, query)
    : kind === 'dessert'
      ? searchCatalogue(catalogue.desserts, query)
      : searchCatalogue(catalogue.dishes.filter((dish) => dish.mealRole !== 'side'), query);
  const typeLabel = kind === 'combo' ? 'meal combination' : kind === 'dessert' ? 'dessert' : 'dish';
  const results = document.querySelector('#picker-results');
  if (results) results.innerHTML = items.length
    ? listSelectable(items, kind)
    : emptyState('No matching items', `No ${typeLabel} matches that search.`);
  if (results) localizeSubtree(results);
};

const setSearchValueAndRender = (input) => {
  const selectionStart = input.selectionStart;
  const selectionEnd = input.selectionEnd;
  const id = input.id;
  if (id === 'dish-search') state.search = input.value;
  else if (id === 'meal-search') state.mealSearch = input.value;
  else if (id === 'dessert-search') state.dessertSearch = input.value;
  renderPage();
  const next = document.getElementById(id);
  if (next) {
    next.focus({ preventScroll: true });
    if (selectionStart != null && selectionEnd != null) next.setSelectionRange(selectionStart, selectionEnd);
  }
};

const saveSettingsForm = async (form) => {
  const values = new FormData(form);
  const preferences = {
    ...state.data.preferences,
    preferredCuisines: values.getAll('preferredCuisines'),
    preferredCategories: values.getAll('preferredCategories'),
    dietaryRestrictions: [String(values.get('dietaryRestrictions') || '')].filter(Boolean),
    recommendationMode: String(values.get('recommendationMode') || 'dish'),
    timePreference: values.get('timePreference') || null,
    effortPreference: values.get('effortPreference') || null,
    spicePreference: values.get('spicePreference') || null,
    theme: String(values.get('theme') || 'system'),
    language: String(values.get('language') || 'en'),
    timezone: String(values.get('timezone') || 'Asia/Karachi')
  };
  await savePreferences(preferences);
  await refreshData();
  showMessage('Household preferences saved on this device.');
};

const saveDinnerFilters = (form) => {
  const values = new FormData(form);
  const time = String(values.get('time') || '');
  const timeRanges = {
    '': { minMinutes: null, maxMinutes: null },
    under30: { minMinutes: null, maxMinutes: 29 },
    '30-45': { minMinutes: 30, maxMinutes: 45 },
    '45-60': { minMinutes: 45, maxMinutes: 60 },
    over60: { minMinutes: 61, maxMinutes: null }
  };
  const range = timeRanges[time] || timeRanges[''];
  state.dinnerFilters = {
    ...state.dinnerFilters,
    cuisines: values.get('cuisine') ? [String(values.get('cuisine'))] : [],
    categories: values.get('category') ? [String(values.get('category'))] : [],
    occasion: String(values.get('occasion') || ''),
    effort: String(values.get('effort') || ''),
    spice: String(values.get('spice') || ''),
    ...range,
    quick: time === 'under30' || time === '30-45'
  };
  state.shownSuggestions.clear();
  getRecommendation();
  closeDialog();
  renderPage();
};

const saveExploreFilters = (form) => {
  const values = new FormData(form);
  state.exploreFilters = {
    category: String(values.get('category') || ''),
    cuisine: String(values.get('cuisine') || ''),
    region: String(values.get('region') || ''),
    dietary: String(values.get('dietary') || ''),
    occasion: String(values.get('occasion') || ''),
    maxMinutes: String(values.get('maxMinutes') || ''),
    effort: String(values.get('effort') || ''),
    spice: String(values.get('spice') || ''),
    favourites: values.has('favourites')
  };
  closeDialog();
  renderPage();
  document.querySelector('[data-action="open-explore-filters"]')?.focus({ preventScroll: true });
};

const saveDessertFilters = (form) => {
  const values = new FormData(form);
  state.dessertCategory = String(values.get('category') || '');
  state.dessertCuisine = String(values.get('cuisine') || '');
  state.dessertOccasion = String(values.get('occasion') || '');
  state.showDessertFavourites = values.has('favourites');
  closeDialog();
  renderPage();
  document.querySelector('[data-action="open-dessert-filters"]')?.focus({ preventScroll: true });
};

const updateFavourite = async (type, id) => {
  const isSaved = await toggleFavourite(type, id);
  state.data = await loadHouseholdData();
  renderPage();
  if (document.querySelector('#app-dialog')?.open) {
    document.querySelectorAll(`#app-dialog [data-action="toggle-favourite"][data-id="${CSS.escape(id)}"]`).forEach((button) => {
      button.setAttribute('aria-pressed', String(isSaved));
      button.classList.toggle('is-favourite', isSaved);
      if (button.textContent.includes('Remove from') || button.textContent.includes('Add to')) {
        button.textContent = isSaved ? 'Remove from Favourites' : 'Add to Favourites';
      }
      localizeSubtree(button);
    });
  }
  showMessage(isSaved ? 'Added to Favourites.' : 'Removed from Favourites.');
};

const attachDessertToDate = async (date, dessertId) => {
  const entry = state.data.plans[date];
  if (!entry) {
    closeDialog();
    showMessage('Choose a dinner for this day before adding a dessert.', true);
    openDayDialog(date);
    return;
  }
  await savePlanEntry({ ...entry, dessertId, manual: entry.manual, weekStart: entry.weekStart });
  closeDialog();
  await refreshData();
  showMessage('Optional dessert added to the planned dinner.');
};

const applyGeneratedWeek = async () => {
  const preview = state.weekPreview;
  if (!preview) return;
  const entries = Object.values(preview.days).map((entry) => ({
    ...entry,
    weekStart: preview.weekStart
  }));
  const emptyReplacements = preview.replacedDates.filter((date) => !preview.days[date]);
  await savePlanWeek(entries, emptyReplacements);
  state.weekPreview = null;
  closeDialog();
  await refreshData();
  showMessage('Your meal plan was updated.');
};

const exportHouseholdData = async () => {
  const snapshot = await getDataSnapshot();
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `aj-keya-pakay-backup-${state.todayKey}.json`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  showMessage('Household data exported. Keep the backup somewhere safe.');
};

const previewImportFile = async (file) => {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    showMessage('This backup is larger than 5 MB. No data was changed.', true);
    return;
  }
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch (error) {
    console.warn('Backup import JSON could not be parsed.', error);
    showMessage('This file is not valid JSON. Your existing data is unchanged.', true);
    return;
  }
  const errors = validateImport(parsed);
  if (errors.length) {
    showMessage(`Backup validation failed: ${errors.slice(0, 3).join(' ')}`, true);
    return;
  }
  state.pendingImport = parsed;
  openConfirmation(
    'Replace household data?',
    'The validated backup will replace current Favourites, plans, history and preferences. Export a backup first if you may need the current data.',
    'Replace household data',
    'confirm-import'
  );
};

const dispatchAction = async (button) => {
  const { action, id, type, kind, date, mode, value, question, step, combination, index, moveAction } = button.dataset;
  switch (action) {
    case 'close-dialog':
      state.pendingMove = null;
      closeDialog();
      break;
    case 'focus-search':
      location.hash = '#/explore';
      window.setTimeout(() => document.querySelector('#dish-search')?.focus(), 0);
      break;
    case 'surprise': openSurprise(); break;
    case 'set-mode':
      if (mode === 'dish' || mode === 'combo') {
        state.mode = mode;
        state.shownSuggestions.clear();
        await savePreferences({ ...state.data.preferences, recommendationMode: mode });
        state.data = await loadHouseholdData();
        getRecommendation();
        renderPage();
      }
      break;
    case 'get-another':
      getRecommendation(true);
      renderPage();
      if (!state.suggestion) showMessage('No more ideas fit this set of filters. Clear optional filters to continue.', true);
      break;
    case 'not-tonight':
      state.rejectedTonight.add(id);
      await saveFeedback({ date: state.todayKey, itemId: id, type: 'not-tonight' });
      getRecommendation();
      renderPage();
      showMessage('Skipped for tonight. This is not a permanent dislike.');
      break;
    case 'choose-tonight':
      confirmPlanSelection(state.todayKey, kind || 'dish', id);
      break;
    case 'open-dish': openDishDetails(id); break;
    case 'open-dessert': openDessertDetails(id); break;
    case 'open-combination': openCombinationDetails(id); break;
    case 'replace-component': openReplaceComponent(combination, Number(index)); break;
    case 'select-component': {
      const combo = combinationsById.get(combination);
      const selected = dishesById.get(id);
      if (!combo || !selected) break;
      state.comboOverrides ||= {};
      state.comboOverrides[combination] ||= {};
      const component = combo.components[Number(index)];
      state.comboOverrides[combination][Number(index)] = {
        dishId: id, label: selected.name, role: component?.role || 'side'
      };
      openCombinationDetails(combination);
      break;
    }
    case 'toggle-favourite': await updateFavourite(type, id); break;
    case 'toggle-disliked': {
      const current = state.data.preferences.dislikedDishIds || [];
      const dislikedDishIds = current.includes(id) ? current.filter((dishId) => dishId !== id) : [...current, id];
      await savePreferences({ ...state.data.preferences, dislikedDishIds });
      await refreshData();
      openDishDetails(id);
      showMessage(dislikedDishIds.includes(id) ? 'Dish excluded from future recommendations.' : 'Dish can appear in recommendations again.');
      break;
    }
    case 'restore-disliked': {
      const dislikedDishIds = (state.data.preferences.dislikedDishIds || []).filter((dishId) => dishId !== id);
      await savePreferences({ ...state.data.preferences, dislikedDishIds });
      await refreshData();
      break;
    }
    case 'choose-planner-date': selectDateDialog(id, kind || 'dish'); break;
    case 'choose-dessert-date': chooseDessertForDate(id); break;
    case 'select-plan-date':
      closeDialog();
      confirmPlanSelection(date, kind || 'dish', id);
      break;
    case 'cancel-selection':
      state.pendingSelection = null;
      closeDialog();
      break;
    case 'confirm-selection':
      if (state.pendingSelection) await commitPlanSelection(
        state.pendingSelection.date, state.pendingSelection.kind, state.pendingSelection.id
      );
      break;
    case 'edit-date': openDayDialog(date); break;
    case 'day-options': openDayDialog(date); break;
    case 'open-move': openMoveDialog(date, moveAction); break;
    case 'open-picker': openPicker(date, kind); break;
    case 'pick-item':
      if (kind === 'dessert') await attachDessertToDate(state.picker.date, id);
      else {
        const selectedKind = kind === 'combo' ? 'combo' : 'dish';
        closeDialog();
        confirmPlanSelection(state.picker.date, selectedKind, id);
      }
      break;
    case 'attach-dessert': await attachDessertToDate(date, id); break;
    case 'remove-dessert': {
      const entry = state.data.plans[date];
      if (entry) {
        await savePlanEntry({ ...entry, dessertId: null, manual: entry.manual, weekStart: entry.weekStart });
        closeDialog();
        await refreshData();
        showMessage('Dessert removed from this dinner.');
      }
      break;
    }
    case 'toggle-lock': {
      const entry = state.data.plans[date];
      if (!entry) break;
      await savePlanEntry({ ...entry, locked: !entry.locked, manual: entry.manual, weekStart: entry.weekStart });
      closeDialog();
      await refreshData();
      showMessage(entry.locked ? 'Day unlocked.' : 'Day locked against automatic changes.');
      break;
    }
    case 'mark-cooked':
      await markPlanCooked(date);
      closeDialog();
      await refreshData();
      showMessage('Dinner marked as cooked and added to history.');
      break;
    case 'mark-skipped':
      await markPlanSkipped(date);
      closeDialog();
      await refreshData();
      showMessage('Dinner marked as skipped. It was not added to cooking history.');
      break;
    case 'clear-plan':
      state.pendingClearDate = date;
      openConfirmation('Remove this planned dinner?', 'Cooking history is kept even when you remove a plan.', 'Remove dinner', 'confirm-clear-plan');
      break;
    case 'confirm-clear-plan':
      if (state.pendingClearDate) {
        await removePlanEntry(state.pendingClearDate);
        state.pendingClearDate = null;
        closeDialog();
        await refreshData();
        showMessage('Dinner removed from the plan.');
      }
      break;
    case 'confirm-move':
      {
        const target = document.querySelector('#move-target')?.value;
        const operation = moveAction || 'move';
        if (!target) {
          showMessage('Choose a different day first.', true);
          break;
        }
        if (operation === 'swap' && !state.data.plans[target]) {
          showMessage('Choose a day with a planned dinner to swap.', true);
          break;
        }
        if (operation !== 'swap' && state.data.plans[target]) {
          state.pendingMove = { date, target, operation };
          openConfirmation(
            'Replace the destination dinner?',
            `${operation === 'move' ? 'Moving' : 'Copying'} this dinner will replace the planned dinner on the selected day. Cooking history remains unchanged.`,
            `Replace destination and ${operation}`,
            'confirm-move-replacement'
          );
          break;
        }
        await movePlanEntry(date, target, operation);
        closeDialog();
        await refreshData();
        showMessage(operation === 'move' ? 'Dinner moved.' : operation === 'copy' ? 'Dinner copied.' : 'Dinners swapped.');
      }
      break;
    case 'confirm-move-replacement':
      if (state.pendingMove) {
        const { date: fromDate, target, operation } = state.pendingMove;
        await movePlanEntry(fromDate, target, operation, true);
        state.pendingMove = null;
        closeDialog();
        await refreshData();
        showMessage(operation === 'move' ? 'Dinner moved and the destination plan replaced.' : 'Dinner copied and the destination plan replaced.');
      }
      break;
    case 'change-week':
      state.weekOffset += Number(step);
      renderPage();
      break;
    case 'current-week':
      state.weekOffset = 0;
      renderPage();
      break;
    case 'generate-week': generateWeekPreview(false); break;
    case 'regenerate-week': generateWeekPreview(Boolean(state.weekPreview?.replacedDates.length)); break;
    case 'preview-replace-unlocked': generateWeekPreview(true); break;
    case 'apply-week': await applyGeneratedWeek(); break;
    case 'browse-explore': location.hash = '#/explore'; closeDialog(); break;
    case 'browse-meals': location.hash = '#/meals'; closeDialog(); break;
    case 'dinner-filters': openDinnerFilters(); break;
    case 'clear-dinner-filters':
      state.dinnerFilters = { dietary: [], categories: [], cuisines: [], quick: false, maxMinutes: null, minMinutes: null, effort: '', occasion: '', spice: '' };
      state.shownSuggestions.clear();
      getRecommendation();
      closeDialog();
      renderPage();
      break;
    case 'quick-diet': {
      const selected = state.dinnerFilters.dietary || [];
      state.dinnerFilters.dietary = selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value];
      state.shownSuggestions.clear();
      getRecommendation();
      renderPage();
      break;
    }
    case 'quick-category': {
      const selected = state.dinnerFilters.categories || [];
      state.dinnerFilters.categories = selected.includes(value) ? [] : [value];
      state.shownSuggestions.clear();
      getRecommendation();
      renderPage();
      break;
    }
    case 'quick-time':
      state.dinnerFilters.quick = !state.dinnerFilters.quick;
      state.dinnerFilters.maxMinutes = state.dinnerFilters.quick ? 45 : null;
      state.dinnerFilters.minMinutes = null;
      state.shownSuggestions.clear();
      getRecommendation();
      renderPage();
      break;
    case 'open-explore-filters': openExploreFilters(); break;
    case 'clear-explore-filters':
      state.exploreFilters = { category: '', cuisine: '', region: '', dietary: '', occasion: '', maxMinutes: '', effort: '', spice: '', favourites: false };
      closeDialog();
      renderPage();
      document.querySelector('[data-action="open-explore-filters"]')?.focus({ preventScroll: true });
      break;
    case 'open-dessert-filters': openDessertFilters(); break;
    case 'clear-dessert-filters':
      state.dessertCategory = '';
      state.dessertCuisine = '';
      state.dessertOccasion = '';
      state.showDessertFavourites = false;
      closeDialog();
      renderPage();
      document.querySelector('[data-action="open-dessert-filters"]')?.focus({ preventScroll: true });
      break;
    case 'set-meal-category':
      state.mealCategory = value;
      renderPage();
      break;
    case 'dessert-surprise': openDessertSuggestion(); break;
    case 'open-favourites': openFavorites(); break;
    case 'export-data': await exportHouseholdData(); break;
    case 'confirm-reset':
      openConfirmation('Reset all household data?', 'This permanently removes household preferences, Favourites, meal plans, feedback and cooking history from this browser. Export a backup first if you need it.', 'Reset all data', 'reset-data');
      break;
    case 'reset-data':
      await clearHouseholdData();
      state.data = await loadHouseholdData();
      state.todayKey = todayInTimezone(state.data.preferences.timezone);
      state.mode = state.data.preferences.recommendationMode;
      state.rejectedTonight.clear();
      state.shownSuggestions.clear();
      getRecommendation();
      closeDialog();
      renderPage();
      showMessage('Household data was reset.');
      break;
    case 'clear-history':
      openConfirmation('Clear cooking history?', 'Your meal plans and Favourites will remain. Cooking history will no longer influence recommendations.', 'Clear history', 'confirm-clear-history');
      break;
    case 'confirm-clear-history':
      await clearCookingHistory();
      closeDialog();
      await refreshData();
      showMessage('Cooking history cleared.');
      break;
    case 'confirm-import':
      if (state.pendingImport) {
        await importHouseholdData(state.pendingImport);
        state.pendingImport = null;
        closeDialog();
        await refreshData();
        showMessage('Household data restored from the backup.');
      }
      break;
    case 'answer-surprise':
      if (question === 'cuisine') {
        const selected = state.surpriseAnswers.cuisines;
        state.surpriseAnswers.cuisines = value === 'No Preference'
          ? (selected.includes(value) ? [] : [value])
          : [...selected.filter((item) => item !== 'No Preference'), ...(selected.includes(value) ? [] : [value])];
      } else if (question === 'count') {
        state.surpriseAnswers.count = Number(value);
      } else state.surpriseAnswers[question] = value;
      renderSurpriseQuestion();
      break;
    case 'next-surprise': {
      const current = state.surpriseQuestion;
      if (current === 'occasion' && !state.surpriseAnswers.occasion) {
        const error = document.querySelector('#wizard-error');
        if (error) {
          error.hidden = false;
          error.textContent = 'Choose an occasion to continue.';
        }
        break;
      }
      if (current === 'count') {
        generateSurpriseResults();
        break;
      }
      const sequence = questionnaireSequence();
      state.surpriseQuestion = sequence[Math.min(sequence.length - 1, sequence.indexOf(current) + 1)];
      renderSurpriseQuestion();
      break;
    }
    case 'back-surprise': {
      const sequence = questionnaireSequence();
      const position = sequence.indexOf(state.surpriseQuestion);
      if (position > 0) state.surpriseQuestion = sequence[position - 1];
      renderSurpriseQuestion();
      break;
    }
    case 'skip-surprise':
      if (question === 'cuisine') state.surpriseAnswers.cuisines = [];
      else if (question === 'style') state.surpriseAnswers.style = 'No Preference';
      {
        const sequence = questionnaireSequence();
        state.surpriseQuestion = sequence[Math.min(sequence.length - 1, sequence.indexOf(question) + 1)];
        renderSurpriseQuestion();
      }
      break;
    case 'edit-surprise':
      state.surpriseQuestion = 'occasion';
      renderSurpriseQuestion();
      break;
    case 'another-surprise-batch':
      generateSurpriseResults();
      if (!state.surpriseResults.length) showMessage('All matching dishes have been shown. Broaden optional filters or change your answers.', true);
      break;
    case 'broaden-surprise':
      generateSurpriseResults(true);
      break;
    case 'update-app':
      if (state.updateServiceWorker) await state.updateServiceWorker(true);
      break;
    case 'dismiss-update':
      document.querySelector('#update-banner').hidden = true;
      break;
    case 'install-app':
      if (installPrompt) {
        await installPrompt.prompt();
        await installPrompt.userChoice;
        installPrompt = null;
        document.querySelector('#install-banner').hidden = true;
      }
      break;
    case 'dismiss-install':
      installDismissed = true;
      document.querySelector('#install-banner').hidden = true;
      break;
    case 'reload-app': location.reload(); break;
    default: break;
  }
};

const handleClick = (event) => {
  const button = event.target.closest('[data-action]');
  if (!button || !app.contains(button)) return;
  event.preventDefault();
  dispatchAction(button).catch((error) => handleError(error, button.dataset.action.replaceAll('-', ' ')));
};

const handleSubmit = (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  if (form.id === 'settings-form') {
    event.preventDefault();
    saveSettingsForm(form).catch((error) => handleError(error, 'save household preferences'));
  } else if (form.id === 'dinner-filter-form') {
    event.preventDefault();
    saveDinnerFilters(form);
  } else if (form.id === 'explore-filter-form') {
    event.preventDefault();
    saveExploreFilters(form);
  } else if (form.id === 'dessert-filter-form') {
    event.preventDefault();
    saveDessertFilters(form);
  }
};

const handleInput = (event) => {
  const input = event.target;
  if (input.id === 'picker-search') {
    state.picker.query = input.value;
    refreshPickerResults();
  } else if (['dish-search', 'meal-search', 'dessert-search'].includes(input.id)) {
    setSearchValueAndRender(input);
  }
};

const handleChange = (event) => {
  const input = event.target;
  if (input.id === 'sort-select') {
    state.sort = input.value;
    renderPage();
  } else if (input.id === 'import-file' && input.files?.[0]) {
    previewImportFile(input.files[0]).catch((error) => handleError(error, 'validate import'));
    input.value = '';
  }
};

const initializePwa = () => {
  try {
    state.updateServiceWorker = registerSW({
      immediate: true,
      onNeedRefresh() {
        state.updateReady = true;
        const banner = document.querySelector('#update-banner');
        if (banner) banner.hidden = false;
      },
      onOfflineReady() {
        showMessage('Aj Keya Pakay is ready to use offline.');
      },
      onRegisterError(error) {
        console.error('Service worker registration failed.', error);
        showMessage('Offline support could not be enabled. Online use is still available.', true);
      }
    });
  } catch (error) {
    console.error('Progressive web app registration failed.', error);
    showMessage('Offline support could not be enabled. Online use is still available.', true);
  }
};

const initialize = async () => {
  try {
    await initializeDatabase();
    state.data = await loadHouseholdData();
    state.todayKey = todayInTimezone(state.data.preferences.timezone);
    state.page = routeFromHash();
    state.mode = state.data.preferences.recommendationMode;
    state.dinnerFilters.dietary = [];
    const todaysPlan = state.data.plans[state.todayKey];
    if (todaysPlan && todaysPlan.kind === state.mode && itemForEntry(todaysPlan)) {
      const item = itemForEntry(todaysPlan);
      state.suggestion = { item, score: 0, reasons: ['Already selected for tonight'] };
      state.shownSuggestions.add(item.id);
    } else {
      getRecommendation();
    }
    app.innerHTML = shellMarkup();
    const dialog = document.querySelector('#app-dialog');
    dialog?.addEventListener('close', () => {
      if (dialogTrigger?.isConnected) dialogTrigger.focus({ preventScroll: true });
    });
    app.addEventListener('load', handleFoodImageLoad, true);
    app.addEventListener('error', handleFoodImageError, true);
    app.addEventListener('click', handleClick);
    app.addEventListener('submit', handleSubmit);
    app.addEventListener('input', handleInput);
    app.addEventListener('change', handleChange);
    window.addEventListener('hashchange', () => {
      const next = routeFromHash();
      if (next !== state.page) {
        state.page = next;
        renderPage();
        if (next === 'tonight') getRecommendation();
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
      if (state.data.preferences.theme === 'system') applyTheme();
    });
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      installPrompt = event;
      if (!installDismissed) document.querySelector('#install-banner').hidden = false;
    });
    window.addEventListener('appinstalled', () => {
      installPrompt = null;
      document.querySelector('#install-banner').hidden = true;
      showMessage('Aj Keya Pakay was installed.');
    });
    renderPage();
    initializePwa();
  } catch (error) {
    showCriticalError(error);
  }
};

initialize();
