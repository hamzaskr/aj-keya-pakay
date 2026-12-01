import { describe, expect, it } from 'vitest';
import { catalogue } from '../data/catalogue.js';
import { formatDate, normalizeLanguage, t, translatePhrase } from './strings.js';

describe('Hinglish localization', () => {
  it('uses the Roman Urdu locale for old Urdu preferences and backups', () => {
    expect(normalizeLanguage('ur')).toBe('ur-Latn');
    expect(t('navTonight', 'ur')).toBe('Aaj raat');
    expect(t('navTonight', 'ur-Latn')).toBe('Aaj raat');
  });

  it('formats calendar labels in Roman letters', () => {
    const label = formatDate('2026-12-01', 'ur-Latn', {
      weekday: 'long', month: 'long', day: 'numeric'
    });
    expect(label).toContain('Mangal');
    expect(label).toContain('Desambar');
    expect(label).not.toMatch(/[\u0600-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/);
  });

  it('translates matching interface copy and leaves unknown proper names intact', () => {
    expect(translatePhrase('What sounds good?', 'ur-Latn')).toBe('Aaj kya khanay ka dil hai?');
    expect(translatePhrase('Chicken Karahi', 'ur-Latn')).toBe('Chicken Karahi');
    expect(translatePhrase('View Chicken Karahi', 'ur-Latn')).toBe('Dekhein Chicken Karahi');
    expect(translatePhrase('This week', 'ur-Latn')).toBe('Yeh hafta');
    expect(translatePhrase('Photo unavailable', 'ur-Latn')).toBe('Tasveer mojood nahi');
    expect(translatePhrase('2 of 5 requested ideas · optional filters broadened', 'ur-Latn'))
      .toBe('2 / 5 mein se ideas · optional filters barha diye');
    expect(translatePhrase('Question 2 of 6', 'ur-Latn')).toBe('Sawal 2 / 6');
  });

  it('provides complete Latin-script names and descriptions for every dish and dessert', () => {
    const items = [...catalogue.dishes, ...catalogue.desserts];
    expect(items.length).toBeGreaterThan(0);
    for (const item of items) {
      expect(item.nameHinglish?.trim(), `${item.id} name`).toBeTruthy();
      expect(item.descriptionHinglish?.trim(), `${item.id} description`).toBeTruthy();
      expect(item.nameHinglish).not.toMatch(/[\u0600-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/);
      expect(item.descriptionHinglish).not.toMatch(/[\u0600-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/);
    }
  });

  it('provides Latin-script names and subtitles for every meal combination', () => {
    expect(catalogue.combinations.length).toBeGreaterThan(0);
    for (const combination of catalogue.combinations) {
      expect(combination.nameHinglish?.trim(), `${combination.id} name`).toBeTruthy();
      expect(combination.subtitleHinglish?.trim(), `${combination.id} subtitle`).toBeTruthy();
      expect(combination.nameHinglish).not.toMatch(/[\u0600-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/);
      expect(combination.subtitleHinglish).not.toMatch(/[\u0600-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/);
    }
  });
});
