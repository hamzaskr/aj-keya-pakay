import { icon } from './icons.js';
import { isHinglish, localizedItemText, t, translatePhrase } from '../localization/strings.js';

export const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

export const slug = (value = '') => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'food';

export const foodTile = (item, extraClass = '') => `
  <div class="food-tile tone-${slug(item.category)} ${extraClass}" aria-hidden="true">
    <span class="food-emoji">${escapeHtml(item.emoji || '🍽️')}</span>
    <span class="food-pattern"></span>
  </div>`;

export const favouriteButton = (type, id, label, active, language = 'en') => `
  <button class="icon-button favourite-button ${active ? 'is-favourite' : ''}"
    type="button" data-action="toggle-favourite" data-type="${escapeHtml(type)}" data-id="${escapeHtml(id)}"
    aria-label="${t(active ? 'saved' : 'save', language)}: ${escapeHtml(label)}"
    aria-pressed="${active ? 'true' : 'false'}">${icon('Heart', 18)}</button>`;

export const dishCard = (dish, favouriteIds, language = 'en') => {
  const name = localizedItemText(dish, 'name', language);
  return `
  <article class="food-card">
    <button class="food-card-art" type="button" data-action="open-dish" data-id="${escapeHtml(dish.id)}"
      aria-label="View ${escapeHtml(name)}">${foodTile(dish)}<span class="card-category">${escapeHtml(translatePhrase(dish.category, language))}</span></button>
    ${favouriteButton('dish', dish.id, name, favouriteIds.has(dish.id), language)}
    <div class="food-card-copy">
      <button class="card-title" type="button" data-action="open-dish" data-id="${escapeHtml(dish.id)}">${escapeHtml(name)}</button>
      ${!isHinglish(language) && dish.urdu ? `<span class="urdu-name" lang="ur" dir="rtl">${escapeHtml(dish.urdu)}</span>` : ''}
      <p class="card-meta"><span>${escapeHtml(translatePhrase(dish.cuisine, language))}</span>
        ${dish.cookingTimeMinutes != null ? `<span>${icon('Clock3', 14)} ${language === 'en' ? `${dish.cookingTimeMinutes} min est.` : `Takreeban ${dish.cookingTimeMinutes} minute`}</span>` : ''}</p>
    </div>
  </article>`;
};

export const dessertCard = (dessert, favouriteIds, language = 'en') => {
  const name = localizedItemText(dessert, 'name', language);
  return `
  <article class="food-card">
    <button class="food-card-art" type="button" data-action="open-dessert" data-id="${escapeHtml(dessert.id)}"
      aria-label="View ${escapeHtml(name)}">${foodTile(dessert)}<span class="card-category">${escapeHtml(translatePhrase(dessert.category, language))}</span></button>
    ${favouriteButton('dessert', dessert.id, name, favouriteIds.has(dessert.id), language)}
    <div class="food-card-copy">
      <button class="card-title" type="button" data-action="open-dessert" data-id="${escapeHtml(dessert.id)}">${escapeHtml(name)}</button>
      ${!isHinglish(language) && dessert.urdu ? `<span class="urdu-name" lang="ur" dir="rtl">${escapeHtml(dessert.urdu)}</span>` : ''}
      <p class="card-meta"><span>${escapeHtml(translatePhrase(dessert.cuisine, language))}</span><span>${escapeHtml(translatePhrase(dessert.occasions?.[0] || 'For any occasion', language))}</span></p>
    </div>
  </article>`;
};

export const combinationCard = (combination, dishesById, favouriteIds, language = 'en') => {
  const main = dishesById.get(combination.mainDishId || combination.main);
  const name = localizedItemText(combination, 'name', language);
  const subtitle = localizedItemText(combination, 'subtitle', language) || localizedItemText(combination, 'description', language);
  return `
    <article class="combination-card">
      <button class="combination-art" type="button" data-action="open-combination" data-id="${escapeHtml(combination.id)}"
        aria-label="View ${escapeHtml(name)}">${foodTile(main || combination)}<span class="card-category">${escapeHtml(translatePhrase(combination.tag || 'Curated dinner', language))}</span></button>
      ${favouriteButton('combo', combination.id, name, favouriteIds.has(combination.id), language)}
      <div class="combination-copy">
        <p class="eyebrow">${escapeHtml(translatePhrase(combination.cuisine, language))} <span aria-hidden="true">·</span> ${translatePhrase('Curated meal', language)}</p>
        <button class="card-title" type="button" data-action="open-combination" data-id="${escapeHtml(combination.id)}">${escapeHtml(name)}</button>
        <p>${escapeHtml(subtitle)}</p>
        <ul class="component-chips">${(combination.components || []).slice(0, 3).map((component) =>
    `        <li>${escapeHtml(localizedItemText(dishesById.get(component.dishId), 'name', language) || translatePhrase(component.label, language))}</li>`).join('')}</ul>
        <button class="text-button" type="button" data-action="open-combination" data-id="${escapeHtml(combination.id)}">See this dinner ${icon('ArrowRight', 16)}</button>
      </div>
    </article>`;
};

export const emptyState = (title, text, action = '', label = '') => `
  <div class="empty-state" role="status">
    <span class="empty-symbol" aria-hidden="true">🍽️</span>
    <h2>${escapeHtml(title)}</h2><p>${escapeHtml(text)}</p>
    ${action && label ? `<button class="button button-secondary" type="button" data-action="${escapeHtml(action)}">${escapeHtml(label)}</button>` : ''}
  </div>`;

export const tags = (items = [], language = 'en') => items
  .map((item) => `<span class="tag">${escapeHtml(translatePhrase(item, language))}</span>`).join('');
