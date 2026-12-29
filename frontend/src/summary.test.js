// Run these with "npm test". They check the words and numbers without a browser or a backend

import assert from "node:assert/strict";
import { test } from "node:test";
import { daysUntil, formatMinutes, getLastDays, sayDay } from "./dates.js";
import { getDue, getKgLifted, getStudyMinutes, pickFun, sayDueDay, summarise } from "./summary.js";

const TODAY = "2026-12-28";
const NOW = new Date("2026-12-28T10:00");
const EMPTY = {
  assignments: [], sessions: [], subjects: [], workouts: [], played: [], sports: [],
  meals: [], sleep: [], tasks: [], fun: [], targets: {},
};

test("days are counted over the end of a month and a year", () => {
  assert.equal(daysUntil("2027-01-12", TODAY), 15);
  assert.equal(sayDay("2026-12-29", TODAY), "Tomorrow");
  assert.equal(sayDay("2026-12-25", TODAY), "3 days ago");
  assert.deepEqual(getLastDays(3, "2027-01-01"), ["2026-12-30", "2026-12-31", "2027-01-01"]);
});

test("minutes are written as hours and minutes", () => {
  assert.equal(formatMinutes(0), "0m");
  assert.equal(formatMinutes(60), "1h");
  assert.equal(formatMinutes(95), "1h 35m");
});

test("late assignments come first, and finished ones or ones without a date are left out", () => {
  const due = getDue([
    { title: "Later", due_date: "2027-01-03", done: false },
    { title: "Late", due_date: "2026-12-27", done: false },
    { title: "Finished", due_date: "2026-12-26", done: true },
    { title: "No date", due_date: null, done: false },
  ]);
  assert.deepEqual(due.map((a) => a.title), ["Late", "Later"]);
  assert.equal(sayDueDay("2026-12-27", TODAY), "1 day late");
  assert.equal(sayDueDay("2026-12-29", TODAY), "due tomorrow");
});

test("a session that is still running doesn't count as studied yet", () => {
  const started_at = "2026-12-28T09:00:00";
  const sessions = [
    { started_at, ended_at: "2026-12-28T09:40:00", actual_minutes: 40 },
    { started_at, ended_at: null, actual_minutes: null },
  ];
  assert.equal(getStudyMinutes(sessions, TODAY), 40);
});

test("kilos are sets x reps x weight, and exercises without a weight count as 0", () => {
  const workouts = [{ sets: 4, reps: 8, weight_kg: 60 }, { sets: 4, reps: 10, weight_kg: null }];
  assert.equal(getKgLifted(workouts), 1920);
});

test("the study page counts down to the next exam and skips old ones", () => {
  const subjects = [
    { name: "Old", exam_date: "2026-12-20" },
    { name: "SEPM", exam_date: "2027-01-12" },
    { name: "DSA", exam_date: null },
  ];
  const { study } = summarise({ ...EMPTY, subjects }, NOW, "ready");
  assert.equal(study.big, "15 days");
  assert.equal(study.short, "SEPM in 15 days");
});

test("protein counts down to the target, and never below it", () => {
  const meal = (protein_g) => ({ date: TODAY, description: "Paneer", protein_g, calories: 265 });
  const lists = (protein_g) => ({ ...EMPTY, meals: [meal(protein_g)], targets: { protein_g: 130 } });
  assert.equal(summarise(lists(81), NOW, "ready").food.big, "49 g");
  assert.equal(summarise(lists(140), NOW, "ready").food.big, "Done");
});

test("sports: all minutes together, and goals only if a sport has them", () => {
  const sports = [{ name: "Football", has_goals: true }, { name: "Badminton", has_goals: false }];
  const badminton = { date: TODAY, sport: "Badminton", type: "other", minutes: 40, goals: 0, assists: 0, calories_burned: 305 };
  const football = { ...badminton, sport: "Football", type: "match", minutes: 90, goals: 1, calories_burned: 925 };

  const alone = summarise({ ...EMPTY, sports, played: [badminton] }, NOW, "ready").sports;
  assert.equal(alone.sentence, "Last time: Badminton, 40m, today.");
  assert.deepEqual(alone.facts, [["305", "calories, estimated"], [1, "session"]]);

  const both = summarise({ ...EMPTY, sports, played: [football, badminton] }, NOW, "ready").sports;
  assert.equal(both.big, "2h 10m");
  assert.equal(both.sentence, "Last time: Football match, 1h 30m, today.");
  assert.deepEqual(both.facts, [["1,230", "calories, estimated"], [1, "goal"], [0, "assists"]]);
});

test("every part has words, with no data at all and while the backend is off", () => {
  for (const status of ["ready", "loading", "offline"]) {
    const words = summarise(EMPTY, NOW, status);
    assert.equal(Object.keys(words).length, 7);
    for (const { label, big, sentence, facts, short } of Object.values(words)) {
      assert.ok(label && big && short);
      assert.equal(typeof sentence, "string");
      assert.ok(Array.isArray(facts));
    }
  }
});

test("a pick fits in the free time, and your stars decide what comes first", () => {
  const item = (title, minutes, mood, more) => ({
    title, minutes, mood, kind: "movie", status: "want", rating: null, progress: 0, ...more,
  });
  const items = [
    item("Interstellar", 169, "mind-bending", { status: "done", rating: 5 }),
    item("Bad comedy", 90, "funny", { status: "done", rating: 1 }),
    item("Another comedy", 100, "funny"),
    item("Inception", 148, "mind-bending"),
    item("Too long", 240, "mind-bending"),
  ];
  const picks = pickFun(items, "any", 180);
  assert.deepEqual(picks.map((pick) => pick.item.title), ["Inception", "Another comedy"]);
  assert.equal(picks[0].reason, "Because you like Interstellar");
});
