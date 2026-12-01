export const toDateKey = (date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const fromDateKey = (key) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) throw new RangeError(`Invalid date key: ${key}`);
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  if (toDateKey(date) !== key) throw new RangeError(`Invalid calendar date: ${key}`);
  return date;
};

export const addDays = (date, amount) => {
  const result = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  result.setDate(result.getDate() + amount);
  return result;
};

export const startOfWeek = (date) => {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  copy.setDate(copy.getDate() - ((copy.getDay() + 6) % 7));
  return copy;
};

export const weekKeys = (weekStart) => Array.from({ length: 7 }, (_, index) =>
  toDateKey(addDays(weekStart, index))
);

export const daysBetween = (dateKey, otherDateKey) => {
  const left = fromDateKey(dateKey);
  const right = fromDateKey(otherDateKey);
  return Math.round((left.getTime() - right.getTime()) / 86_400_000);
};
