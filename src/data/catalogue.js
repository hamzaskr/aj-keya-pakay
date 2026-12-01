import seed from './catalogue.json';

export const catalogue = seed;
export const { dishes, desserts, combinations } = catalogue;

export const categories = [...new Set(dishes.map((dish) => dish.category))]
  .sort((left, right) => left.localeCompare(right))
  .map((name) => ({
    name,
    count: dishes.filter((dish) => dish.category === name).length
  }));
