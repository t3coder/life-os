import assert from "node:assert/strict";
import { test } from "node:test";
import { isLockedFile, lockFile, openFile } from "./fileLock.js";

const FILE = { app: "LifeOS", tables: { meals: [{ id: 1, description: "पनीर ⚽" }] } };

test("a locked file opens with the right password only", async () => {
  const locked = await lockFile(FILE, "my password");
  assert.equal(isLockedFile(locked), true);
  assert.equal(isLockedFile(FILE), false);
  assert.ok(!JSON.stringify(locked).includes("meals"));
  assert.deepEqual(await openFile(locked, "my password"), FILE);
  assert.equal(await openFile(locked, "My password"), null);
});

test("a changed file doesn't open", async () => {
  const locked = await lockFile(FILE, "a");
  const letter = locked.content[5] === "A" ? "B" : "A";
  assert.equal(await openFile({ ...locked, content: locked.content.slice(0, 5) + letter + locked.content.slice(6) }, "a"), null);
  assert.equal(await openFile({ locked: true, content: "x" }, "a"), null);
});

test("the same file never looks the same twice", async () => {
  const [one, two] = [await lockFile(FILE, "a"), await lockFile(FILE, "a")];
  assert.notEqual(one.content, two.content);
});
