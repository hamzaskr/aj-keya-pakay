import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';

const catalogue = JSON.parse(readFileSync(new URL('../../src/data/catalogue.json', import.meta.url), 'utf8'));

test('primary destinations remain available through client-side navigation', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'What should we cook tonight?' })).toBeVisible();
  await expect(page.locator('.sidebar .nav-link')).toHaveCount(4);

  for (const [route, heading] of [
    ['explore', 'Explore dishes'],
    ['meals', 'Meal combinations'],
    ['planner', 'Weekly meal planner'],
    ['tonight', 'What should we cook tonight?']
  ]) {
    await page.locator(`.sidebar .nav-link[href="#/${route}"]`).click();
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
  }

  await page.locator('.sidebar .nav-link[href="#/explore"]').click();
  await page.locator('.catalogue-tabs a[href="#/meetha"]').click();
  await expect(page.getByRole('heading', { name: 'Meetha & desserts' })).toBeVisible();
  await expect(page.locator('.sidebar .nav-link[href="#/explore"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.breadcrumb')).toContainText('Browse');
});

test('dish and dessert filters open in compact dialogs', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/explore');
  await expect(page.locator('.category-filter')).toHaveCount(0);
  await expect(page.locator('.search-tools .select-label')).toHaveCount(1);

  const dialog = page.locator('#app-dialog');
  const dishFilterButton = page.locator('[data-action="open-explore-filters"]');
  await dishFilterButton.click();
  await expect(dialog).toBeVisible();
  await dialog.locator('#explore-filter-form select[name="category"]').selectOption({ label: 'Bread' });
  await dialog.getByRole('button', { name: 'Apply filters' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(dishFilterButton).toContainText('Filters (1)');
  await expect(dishFilterButton).toBeFocused();

  await page.locator('.catalogue-tabs a[href="#/meetha"]').click();
  await expect(page.locator('.search-tools .select-label')).toHaveCount(0);
  const dessertFilterButton = page.locator('[data-action="open-dessert-filters"]');
  await dessertFilterButton.click();
  await expect(dialog).toBeVisible();
  await dialog.locator('#dessert-filter-form select[name="category"]').selectOption({ label: 'Halwa' });
  await dialog.getByRole('button', { name: 'Apply filters' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(dessertFilterButton).toContainText('Filters (1)');
  await expect(dessertFilterButton).toBeFocused();
});

test('local WebP photos load for dishes, complete dinners, and desserts', async ({ page }) => {
  const expectLoadedPhoto = async (selector, folder) => {
    const image = page.locator(selector).first();
    await expect(image).toHaveAttribute('src', new RegExp(`/images/${folder}/[^/]+\\.webp$`));
    await expect.poll(() => image.evaluate((element) => element.naturalWidth)).toBeGreaterThan(0);
  };

  await page.goto('/#/explore');
  await expectLoadedPhoto('.food-card-art .food-photo', 'dishes');

  await page.goto('/#/meals');
  await expectLoadedPhoto('.combination-art .food-photo', 'meals');

  await page.goto('/#/meetha');
  await expectLoadedPhoto('.food-card-art .food-photo', 'meetha');
});

test('a missing food photo shows a clear fallback while keeping the dish usable', async ({ page }) => {
  await page.goto('/#/explore');
  const card = page.locator('.food-grid .food-card').first();
  await card.locator('.food-photo').evaluate((image) => {
    image.src = '/images/dishes/missing-photo-test.webp';
  });
  await expect(card.locator('.food-photo-fallback')).toHaveText('Photo unavailable');
  await expect(card.locator('.food-photo')).toHaveCount(0);
  await expect(card.locator('.card-art-title')).toBeVisible();
});

test('food cards overlay their titles and cap grid columns by viewport', async ({ page }) => {
  await page.goto('/#/explore');
  const firstCard = page.locator('.food-grid .food-card').first();
  await expect(firstCard.locator('.card-art-title')).toBeVisible();
  await expect(firstCard.locator('.food-photo')).toHaveAttribute('loading', 'lazy');
  await expect(firstCard.locator('.food-photo')).toHaveAttribute('decoding', 'async');

  const columnCountAt = async (width) => {
    await page.setViewportSize({ width, height: 900 });
    return page.locator('.food-grid').evaluate((grid) =>
      getComputedStyle(grid).gridTemplateColumns.split(/\s+/).length
    );
  };
  expect(await columnCountAt(390)).toBe(2);
  expect(await columnCountAt(768)).toBe(3);
  expect(await columnCountAt(1280)).toBe(4);
});

test('Tonight and Planner have no automated WCAG 2.2 A/AA violations', async ({ page }) => {
  for (const route of ['tonight', 'planner']) {
    await page.goto(`/#/${route}`);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  }
});

test('scrollbars use compact app colors without overriding forced-colors mode', async ({ page }) => {
  await page.goto('/#/tonight');
  const scrollbarStyles = await page.evaluate(() => ({
    width: getComputedStyle(document.documentElement).scrollbarWidth,
    color: getComputedStyle(document.documentElement).scrollbarColor,
    webkitWidth: getComputedStyle(document.documentElement, '::-webkit-scrollbar').width
  }));
  expect(scrollbarStyles.width).toBe('thin');
  expect(scrollbarStyles.color).toContain('rgb(119, 126, 116)');
  expect(scrollbarStyles.webkitWidth).toBe('10px');
  const viewportScrollbarSpace = await page.evaluate(() =>
    window.innerWidth - document.documentElement.clientWidth
  );
  expect(viewportScrollbarSpace).toBeLessThanOrEqual(10);
  await page.locator('html').evaluate((element) => { element.dataset.theme = 'dark'; });
  expect(await page.evaluate(() =>
    getComputedStyle(document.documentElement).scrollbarColor
  )).toContain('rgb(147, 163, 152)');
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollbarWidth)).toBe('auto');
});

test('favourites persist across a page reload', async ({ page }) => {
  await page.goto('/#/explore');
  const favourite = page.locator('#page-content .food-card .favourite-button').first();
  await favourite.click();
  await expect(favourite).toHaveAttribute('aria-pressed', 'true');

  await page.reload();
  await expect(page.locator('#page-content .food-card .favourite-button').first())
    .toHaveAttribute('aria-pressed', 'true');
});

test('a validated household backup replaces data and an invalid file does not', async ({ page }) => {
  await page.goto('/#/settings');
  await page.locator('#import-file').setInputFiles({
    name: 'invalid-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}')
  });
  await expect(page.locator('#alert')).toContainText('Backup validation failed');

  const backup = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    catalogueVersion: '1.0.0',
    preferences: {
      id: 'household',
      preferredCuisines: [],
      preferredCategories: [],
      dislikedDishIds: [],
      dietaryRestrictions: [],
      timePreference: null,
      effortPreference: null,
      spicePreference: null,
      recommendationMode: 'dish',
      language: 'ur',
      theme: 'system',
      timezone: 'Asia/Karachi'
    },
    favourites: [{
      key: 'dish:chicken-karahi',
      type: 'dish',
      itemId: 'chicken-karahi',
      createdAt: new Date().toISOString()
    }],
    plans: [],
    history: [],
    feedback: []
  };
  await page.locator('#import-file').setInputFiles({
    name: 'valid-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup))
  });
  await page.locator('#app-dialog [data-action="confirm-import"]').click();
  await expect(page.locator('#page-content')).toContainText('Chicken Karahi');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ur-Latn');
  await expect(page.locator('.sidebar .nav-link span').first()).toHaveText('Aaj raat');
});

test('choosing a dinner does not mark it cooked; cooking records history', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Choose for tonight/ }).click();
  await expect(page.locator('.planned-banner')).toContainText('Planned');
  await expect(page.locator('.planned-banner')).not.toContainText('Cooked');

  await page.getByRole('button', { name: 'Edit dinner' }).click();
  await page.locator('#app-dialog [data-action="mark-cooked"]').click();
  await expect(page.locator('.planned-banner')).toContainText('Cooked');

  await page.locator('.sidebar a[href="#/settings"]').click();
  await expect(page.locator('#page-content')).toContainText('Recently cooked');
});

test('Surprise Me returns distinct results and visibly selects the requested count', async ({ page }) => {
  await page.goto('/');
  await page.locator('#page-content [data-action="surprise"]').click();
  await page.getByRole('button', { name: 'Everyday / Normal Day' }).click();
  await page.locator('#app-dialog [data-action="next-surprise"]').click();
  await page.locator('#app-dialog [data-action="next-surprise"]').click();
  await page.getByRole('button', { name: 'Pakistani' }).click();
  await page.locator('#app-dialog [data-action="next-surprise"]').click();
  await page.locator('#app-dialog [data-action="next-surprise"]').click();

  const fiveSuggestions = page.getByRole('button', { name: 'Five suggestions' });
  await fiveSuggestions.click();
  await expect(fiveSuggestions).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#app-dialog [data-action="next-surprise"]').click();

  const results = page.locator('#app-dialog .result-row h3');
  await expect(results.first()).toBeVisible();
  const names = await results.allTextContents();
  expect(names.length).toBeGreaterThan(0);
  expect(names.length).toBeLessThanOrEqual(5);
  expect(new Set(names).size).toBe(names.length);
});

test('planner can move a dinner into an open evening', async ({ page }) => {
  await page.goto('/#/planner');
  const firstOpenDay = page.locator('#page-content .planner-day').filter({ has: page.getByRole('button', { name: /^Plan / }) }).first();
  await firstOpenDay.getByRole('button', { name: /^Plan / }).click();
  await page.locator('#app-dialog [data-action="open-picker"][data-kind="dish"]').click();
  await page.locator('#app-dialog [data-action="pick-item"]').first().click();

  const plannedDay = page.locator('#page-content .planner-day').filter({ has: page.getByRole('button', { name: /^Edit / }) }).first();
  await plannedDay.getByRole('button', { name: /^Edit / }).click();
  await page.locator('#app-dialog [data-action="open-move"][data-move-action="move"]').click();
  const destination = page.locator('#move-target option').last();
  const destinationValue = await destination.getAttribute('value');
  await page.locator('#move-target').selectOption(destinationValue);
  await page.locator('#app-dialog [data-action="confirm-move"]').click();

  await expect(page.locator('#page-content .planner-day').filter({ hasText: 'Open evening' }).first()).toBeVisible();
  await expect(page.locator('#page-content .planner-day').filter({ hasText: 'Planned' }).first()).toBeVisible();
});

test('moving onto a planned day requires confirmation and preserves the requested move', async ({ page }) => {
  await page.goto('/#/planner');
  for (let index = 0; index < 2; index += 1) {
    await page.locator('#page-content .planner-day').filter({ has: page.getByRole('button', { name: /^Plan / }) })
      .first().getByRole('button', { name: /^Plan / }).click();
    await page.locator('#app-dialog [data-action="open-picker"][data-kind="dish"]').click();
    await page.locator('#app-dialog [data-action="pick-item"]').nth(index).click();
  }

  const plannedDays = page.locator('#page-content .planner-day').filter({
    has: page.getByRole('button', { name: /^Edit / })
  });
  const source = plannedDays.first();
  const sourceName = await source.locator('.planned-meal h3').textContent();
  const targetDate = await plannedDays.nth(1).getAttribute('data-date');
  await source.getByRole('button', { name: /^Edit / }).click();
  await page.locator('#app-dialog [data-action="open-move"][data-move-action="move"]').click();
  await page.locator('#move-target').selectOption(targetDate);
  await page.locator('#app-dialog [data-action="confirm-move"]').click();

  await expect(page.getByRole('heading', { name: 'Replace the destination dinner?' })).toBeVisible();
  await page.locator('#app-dialog [data-action="confirm-move-replacement"]').click();
  await expect(page.locator('#page-content .planner-day').filter({ hasText: sourceName }).first()).toBeVisible();
});

test('the installed app shell opens offline after its first successful load', async ({ page, context }) => {
  await page.goto('/#/explore');
  const serviceWorkerActive = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return Boolean(registration.active);
  });
  expect(serviceWorkerActive).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Explore dishes' })).toBeVisible();
});

test('Hinglish uses Roman Urdu text without changing the app layout', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/#/settings');
  await page.locator('select[name="language"]').selectOption('ur-Latn');
  await page.getByRole('button', { name: 'Save household preferences' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ur-Latn');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('.sidebar')).toBeVisible();
  await expect(page.locator('.settings-panel').nth(1)).toContainText('Hinglish mein Urdu English haroof mein likhi jati hai.');
  await expect(page.locator('.sidebar .nav-link span').first()).toHaveText('Aaj raat');
  expect((await page.locator('.sidebar').boundingBox()).x).toBe(0);
  await page.locator('.sidebar .nav-link[href="#/tonight"]').click();
  await expect(page.getByRole('heading', { name: 'Aaj raat kya pakayen?' })).toBeVisible();
  await expect(page.locator('.tonight-head .intro-copy')).toHaveText('Dinner chunne se woh plan mein shamil hoga, magar paka hua mark nahi hoga.');
  await page.locator('.sidebar .nav-link[href="#/explore"]').click();
  await expect(page.getByRole('heading', { name: 'Khanay dekhein' })).toBeVisible();
  await expect(page.locator('#dish-search')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('#dish-search')).toHaveAttribute('placeholder', 'Dish, Urdu naam, Roman Urdu ya cuisine dhoondein');
  await expect(page.locator('.food-card .urdu-name')).toHaveCount(0);
  const firstCard = page.locator('#page-content .food-card').first();
  const firstDishId = await firstCard.locator('[data-action="open-dish"]').first().getAttribute('data-id');
  const firstDish = catalogue.dishes.find((dish) => dish.id === firstDishId);
  expect(firstDish?.nameHinglish).toBeTruthy();
  expect(firstDish?.descriptionHinglish).toBeTruthy();
  await expect(firstCard.locator('.food-card-art .card-art-title')).toHaveText(firstDish.nameHinglish);
  await firstCard.locator('.food-card-art').click();
  await expect(page.locator('#app-dialog .detail-copy')).toContainText(firstDish.descriptionHinglish);
  await expect(page.locator('#app-dialog')).not.toContainText(/[\u0600-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/);
  await page.keyboard.press('Escape');

  await page.locator('.sidebar .nav-link[href="#/meals"]').click();
  const firstMealCard = page.locator('#page-content .combination-card').first();
  const firstMealId = await firstMealCard.locator('[data-action="open-combination"]').first().getAttribute('data-id');
  const firstMeal = catalogue.combinations.find((meal) => meal.id === firstMealId);
  expect(firstMeal?.nameHinglish).toBeTruthy();
  expect(firstMeal?.subtitleHinglish).toBeTruthy();
  await expect(firstMealCard).toContainText(firstMeal.nameHinglish);
  await expect(firstMealCard).toContainText(firstMeal.subtitleHinglish);
  await expect(firstMealCard.locator('.combination-art .card-art-title')).toHaveText(firstMeal.nameHinglish);
  await firstMealCard.locator('.combination-art').click();
  await expect(page.locator('#app-dialog .detail-copy')).toContainText(firstMeal.descriptionHinglish || firstMeal.subtitleHinglish);
  await page.keyboard.press('Escape');

  await page.locator('.sidebar .nav-link[href="#/explore"]').click();
  await page.locator('.catalogue-tabs a[href="#/meetha"]').click();
  await expect(page.getByRole('heading', { name: 'Meetha aur desserts' })).toBeVisible();
  await expect(page.locator('.dessert-callout')).toContainText('Meethay ke liye bhi jagah rakhein');
  await page.locator('.sidebar .nav-link[href="#/planner"]').click();
  await expect(page.getByRole('heading', { name: 'Haftay bhar ka meal plan' })).toBeVisible();
  await expect(page.locator('.planner-week-controls')).toContainText('Yeh hafta');
  const firstOpenDay = page.locator('#page-content .planner-day').filter({ hasText: 'Khaali shaam' }).first();
  await firstOpenDay.locator('[data-action="edit-date"]').click();
  await expect(page.locator('#app-dialog')).toContainText('Dish chunain');
  await page.locator('#app-dialog [data-action="open-picker"][data-kind="dish"]').click();
  await expect(page.locator('#picker-search')).toHaveAttribute('placeholder', 'Naam, doosray naam ya cuisine se search karein');
  await page.keyboard.press('Escape');

  for (const width of [320, 360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const hasHorizontalOverflow = await page.evaluate(() =>
      document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasHorizontalOverflow, `horizontal overflow at ${width}px`).toBe(false);
    if (width <= 700) {
      await expect(page.locator('.sidebar')).toBeHidden();
      await expect(page.locator('.mobile-nav .nav-link')).toHaveCount(4);
    } else {
      await expect(page.locator('.sidebar')).toBeVisible();
    }
  }
  await page.setViewportSize({ width: 360, height: 800 });
  await page.locator('.mobile-nav .nav-link[href="#/explore"]').click();
  for (const selector of ['.mobile-brand', '#page-content .food-card-art']) {
    expect(await page.locator(selector).first().evaluate((element) =>
      element.getBoundingClientRect().height
    )).toBeGreaterThanOrEqual(44);
  }

  await page.goto('/#/settings');
  await page.locator('select[name="language"]').selectOption('en');
  await page.getByRole('button', { name: 'Ghar ki pasand save karein' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.sidebar .nav-link span').first()).toHaveText('Tonight');
});
