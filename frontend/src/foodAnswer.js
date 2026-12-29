// Changes an answer from foodLookup.js. Each function gives back a new answer with the new total.
// These are plain functions, so they are easy to test

export const hasChoices = (answer) => answer?.items?.some((item) => item.choices?.length > 0) ?? false;

function replaceItem(answer, index, item) {
  const items = answer.items.map((old, i) => (i === index ? item : old));
  if (hasChoices({ items })) return { ...answer, items };
  const sum = (field) => items.reduce((total, one) => total + (one[field] ?? 0), 0);
  return { ...answer, items, calories: sum("calories"), protein_g: Math.round(sum("protein_g") * 10) / 10 };
}

// You picked one of the three choices
export const pickChoice = (answer, index, choice) => replaceItem(answer, index, { ...choice, choices: [] });

// typed is what stands in the grams box. While that isn't a number yet, the old numbers stay
export function changeGrams(answer, index, typed) {
  const item = answer.items[index];
  const grams = Number(typed);
  if (!(grams > 0)) return replaceItem(answer, index, { ...item, typed });
  return replaceItem(answer, index, {
    ...item,
    typed,
    grams,
    calories: Math.round(item.calories_per_gram * grams),
    protein_g: item.protein_per_gram === null ? null : Math.round(item.protein_per_gram * grams * 10) / 10,
  });
}

// What "Save for next time" sends: your numbers and the food they are for. Or null if the text has more than one food
export function makeMyFood(text, answer, calories, protein_g) {
  const items = answer?.items ?? [];
  if (items.length > 1 || (items.length === 0 && /[,;+&]|\band\b/i.test(text))) return null;
  const grams = items[0]?.grams ?? null;
  // Without a weight, the backend reads the amount in the text itself, like in "2 pancakes"
  return { name: grams === null ? text : answer.save_as ?? items[0].name, grams, calories, protein_g };
}
