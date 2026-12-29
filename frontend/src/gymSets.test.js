// Run these with "npm test"

import assert from "node:assert/strict";
import { test } from "node:test";
import { describeSet, getExerciseNames, getLastSet, getSetsOf, joinWorkouts } from "./gymSets.js";
import { getKgLifted, getSets } from "./summary.js";

const TODAY = "2026-12-28";
const set = (id, workout_date, exercise, set_number, reps, weight_kg) =>
  ({ id, workout_date, exercise, set_number, reps, weight_kg });

const SETS = [
  set(5, TODAY, "Squat", 1, 12, 25),
  set(4, "2026-12-26", "Squat", 2, 8, 22.5),
  set(3, "2026-12-26", "Squat", 1, 10, 20),
  set(2, "2026-12-20", "Squat", 3, 5, 15),
];
const WORKOUTS = [
  { id: 1, date: "2026-12-27", exercise: "Push-up", sets: 3, reps: 15, weight_kg: null, notes: null },
  { id: 2, date: "2026-12-01", exercise: "Squat", sets: 4, reps: 8, weight_kg: 60, notes: null },
];

test("a set is written as reps x weight, or only the reps", () => {
  assert.equal(describeSet({ reps: 10, weight_kg: 20 }), "10 x 20kg");
  assert.equal(describeSet({ reps: 15, weight_kg: null }), "15 reps");
});

test("last time is the same set number, on the last day before today", () => {
  assert.deepEqual(getLastSet("squat", 1, TODAY, SETS, WORKOUTS), { reps: 10, weight_kg: 20 });
  assert.deepEqual(getLastSet("Squat", 2, TODAY, SETS, WORKOUTS), { reps: 8, weight_kg: 22.5 });
  assert.equal(getLastSet("Squat", 3, TODAY, SETS, WORKOUTS), null); // only 2 sets that day
  assert.equal(getLastSet("Deadlift", 1, TODAY, SETS, WORKOUTS), null);
});

test("old workouts count as last time too", () => {
  assert.deepEqual(getLastSet("Push-up", 3, TODAY, SETS, WORKOUTS), { reps: 15, weight_kg: null });
  assert.equal(getLastSet("Push-up", 4, TODAY, SETS, WORKOUTS), null);
});

test("sets and old workouts are counted together", () => {
  const all = joinWorkouts(WORKOUTS, SETS);
  assert.deepEqual(all.map((w) => w.date), [TODAY, "2026-12-27", "2026-12-26", "2026-12-26", "2026-12-20", "2026-12-01"]);
  assert.equal(getSets(all, "2026-12-26"), 2);
  assert.equal(getKgLifted(all.filter((w) => w.date === "2026-12-26")), 380);
  assert.deepEqual(getExerciseNames(all), ["Squat", "Push-up"]);
  assert.deepEqual(getSetsOf(SETS, "SQUAT", "2026-12-26").map((s) => s.set_number), [1, 2]);
});
