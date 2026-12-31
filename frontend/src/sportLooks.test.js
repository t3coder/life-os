import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { test } from "node:test";
import { PARTS } from "./parts.js";
import { getObject, getSportLook } from "./sportLooks.js";

test("the name of a sport decides how it looks", () => {
  const looks = {
    Football: "ball", "Futsal on Friday": "ball", Basketball: "basketball", volleyball: "volleyball", Throwball: "volleyball", Badminton: "badminton",
    "Box cricket": "cricket", "Table tennis": "tabletennis", "Ping pong": "tabletennis", Tennis: "tennis",
    "Morning run": "stopwatch", Walking: "stopwatch", Swimming: "goggles", Cycling: "wheel", "Mountain biking": "wheel",
    "Ice hockey": "hockey", Chess: "chess", Yoga: "yoga", "Bikram yoga": "yoga", Golf: "golf", Trekking: "compass",
  };
  for (const [name, object] of Object.entries(looks)) assert.equal(getSportLook(name).object, object, name);
});

test("a sport without its own object gets the medal, and every sport has a symbol", () => {
  assert.equal(getSportLook("Kabaddi").object, "medal");
  assert.equal(getSportLook("Javelin throw").object, "medal");
  assert.notEqual(getSportLook("Swimming").symbol, getSportLook("Kabaddi").symbol);
  for (const name of ["Kabaddi", "Swimming", "Football", ""]) assert.match(getSportLook(name).symbol, /^M/);
});

test("only Sports changes with the sport, and all the photos are there", () => {
  const files = readdirSync(new URL("../public/shots/", import.meta.url));
  const sports = ["Football", "Basketball", "Volleyball", "Badminton", "Cricket", "Table tennis", "Tennis", "Running", "Swimming", "Cycling",
    "Hockey", "Chess", "Yoga", "Golf", "Hiking", "Kabaddi"];
  for (const sport of sports) {
    for (const part of PARTS) {
      const object = getObject(part, sport);
      if (part.id !== "sports") assert.equal(object, part.object);
      for (const file of [`${object}.webp`, `${object}-ring.bin`, `${object}-tilted.bin`]) assert.ok(files.includes(file), file);
    }
  }
});
