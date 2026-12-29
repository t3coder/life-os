import assert from "node:assert/strict";
import { test } from "node:test";

// The tests have no browser, so this is a pretend one
const saved = new Map();
globalThis.localStorage = {
  getItem: (key) => saved.get(key) ?? null,
  setItem: (key, text) => saved.set(key, String(text)),
  removeItem: (key) => saved.delete(key),
};
globalThis.window = { applyLook() {} };

// A "?" with a new number loads the file again, like a refresh does
let refreshes = 0;
const refresh = () => import(`./preferences.js?${++refreshes}`);

test("your choices are still there after a refresh", async () => {
  const before = await refresh();
  assert.equal(before.getPreference("restSeconds"), 90);
  before.setPreference("restSeconds", 120);
  before.setPreference("sound", false);
  before.setPreference("shirt", { name: "ARYA", number: "7" });
  const after = await refresh();
  assert.equal(after.getPreference("restSeconds"), 120);
  assert.equal(after.getPreference("sound"), false);
  assert.deepEqual(after.getPreference("shirt"), { name: "ARYA", number: "7" });
});

test("strange values give the start value", async () => {
  saved.set("rest-seconds", "soon").set("look", "pink").set("shirt", "{").set("voice-silence", "99").set("sound", "maybe");
  const { getPreference } = await refresh();
  const names = ["restSeconds", "look", "silence", "sound"];
  assert.deepEqual(names.map(getPreference), [90, "dark", 1.5, true]);
  assert.equal(getPreference("shirt").number, "10");
});

test("a backup puts your choices back, and a reset forgets them", async () => {
  saved.clear();
  const { exportPreferences, replacePreferences, setPreference } = await refresh();
  setPreference("look", "light");
  saved.set("workout", "{}").set("something-else", "stays");
  const backup = exportPreferences();
  assert.deepEqual(backup, { look: "light" });
  replacePreferences();
  assert.deepEqual([...saved], [["something-else", "stays"]]);
  replacePreferences({ ...backup, evil: "x", "rest-seconds": 5 });
  assert.deepEqual([...saved], [["something-else", "stays"], ["look", "light"]]);
});
