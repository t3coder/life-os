// Run these with "npm test". The numbers come from the backend, this only changes them

import assert from "node:assert/strict";
import { test } from "node:test";
import { changeGrams, hasChoices, makeMyFood, pickChoice } from "./foodAnswer.js";

const poha = {
  name: "Poha", grams: 150, calories: 248, protein_g: 4.5, calories_per_gram: 1.6545, protein_per_gram: 0.0302, choices: [],
};
const biryani = {
  name: "biryani", grams: null, calories: null, protein_g: null,
  choices: [{ name: "Egg biryani", grams: 250, calories: 406, protein_g: 11 }],
};

test("other grams give other numbers, and a half typed number changes nothing", () => {
  const answer = { calories: 248, protein_g: 4.5, items: [poha], save_as: "Poha" };
  const more = changeGrams(answer, 0, "300");
  assert.deepEqual([more.calories, more.protein_g], [496, 9.1]);
  const empty = changeGrams(more, 0, "");
  assert.deepEqual([empty.calories, empty.items[0].typed], [496, ""]);
});

test("there is a total only after you picked one of the choices", () => {
  const answer = { calories: null, protein_g: null, items: [poha, biryani], save_as: null };
  assert.equal(hasChoices(answer), true);
  const picked = pickChoice(answer, 1, biryani.choices[0]);
  assert.equal(hasChoices(picked), false);
  assert.deepEqual([picked.calories, picked.protein_g], [654, 15.5]);
});

test("your own numbers are saved for the right food", () => {
  const answer = { items: [poha], save_as: "Poha" };
  assert.deepEqual(makeMyFood("pohe", answer, 300, 6), { name: "Poha", grams: 150, calories: 300, protein_g: 6 });
  assert.deepEqual(makeMyFood("2 zog", { error: "x" }, 300, null), { name: "2 zog", grams: null, calories: 300, protein_g: null });
  assert.equal(makeMyFood("poha and biryani", { items: [poha, biryani] }, 300, 6), null);
  assert.equal(makeMyFood("poha and zog", { error: "x" }, 300, 6), null);
});
