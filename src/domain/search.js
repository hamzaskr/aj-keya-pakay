export const normalizeSearchText = (value = '') => String(value)
  .normalize('NFC')
  .toLocaleLowerCase()
  .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
  .replace(/[’‘`´]/g, "'")
  .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
  .replace(/[-']/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

export const searchCatalogue = (items, query) => {
  const needle = normalizeSearchText(query);
  if (!needle) return items;
  const terms = needle.split(' ');
  return items.filter((item) => {
    const fields = [
      item.name, item.urdu, item.romanUrdu, ...(item.aliases || []),
      item.category, ...(item.categoryIds || []), item.cuisine, item.region,
      ...(item.tags || []), ...(item.occasions || [])
    ];
    const haystack = normalizeSearchText(fields.filter(Boolean).join(' '));
    return terms.every((term) => haystack.includes(term));
  });
};
