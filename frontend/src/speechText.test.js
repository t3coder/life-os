import assert from "node:assert/strict";
import { test } from "node:test";
import { forSpeaking, joinSounds, rankVoices, splitText, voiceLabel } from "./speechText.js";

test("short words are said in full", () => {
  assert.equal(forSpeaking("Added 100g rice, 129 cal, 2.7 g protein."), "Added 100 grams rice, 129 calories, 2.7 grams protein.");
  assert.equal(forSpeaking("You slept 7h 5m. **Good** 👍 [cheerful]"), "You slept 7 hours 5 minutes. Good cheerful");
  assert.equal(forSpeaking("3 x 10 push ups at 20kg, 1 g fat"), "3 times 10 push ups at 20 kilos, 1 gram fat");
});

test("symbols become pauses, and times and big numbers stay whole", () => {
  assert.equal(forSpeaking("Added Squat, 10 x 22.5kg (3 times)."), "Added Squat, 10 times 22.5 kilos, 3 times.");
  assert.equal(forSpeaking("Badminton, 40m; To-do: Buy milk. You had 1,235 cal at 21:30."), "Badminton, 40 minutes, To-do, Buy milk. You had 1235 calories at 21:30.");
});

test("only the first two sentences are read", () => {
  assert.equal(forSpeaking("One is 2.5. Two! Three? Four."), "One is 2.5. Two!");
  assert.equal(forSpeaking("  "), "");
});

test("pieces are never too long, and no word is lost", () => {
  const long = `${"word ".repeat(70).trim()}. Short one.`;
  const pieces = splitText(long);
  assert.ok(pieces.length > 1 && pieces.every((piece) => piece.length <= 200));
  assert.equal(pieces.join(" "), long);
  assert.deepEqual(splitText("Hi. Bye."), ["Hi. Bye."]);
  assert.deepEqual(splitText(""), []);
});

// A small wav file, like the ones from Groq. extra is a piece before the sound that isn't sound
function makeWav(sound, size = sound.length, extra = "") {
  const more = new TextEncoder().encode(extra);
  const bytes = new Uint8Array(44 + more.length + sound.length);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("RIFF----WAVEfmt "));
  view.setUint32(16, 16, true);
  view.setUint32(24, 24000, true);
  bytes.set(more, 36);
  bytes.set(new TextEncoder().encode("data"), 36 + more.length);
  view.setUint32(40 + more.length, size, true);
  bytes.set(sound, 44 + more.length);
  return bytes.buffer;
}

test("the pieces become one sound, in the right order and with nothing in between", () => {
  const joined = joinSounds([makeWav([1, 2, 3, 4], 0xffffffff), makeWav([5, 6], 2, "LIST\x02\x00\x00\x00ab")]);
  const view = new DataView(joined);
  assert.deepEqual([...new Uint8Array(joined).slice(44)], [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([view.getUint32(24, true), view.getUint32(40, true)], [24000, 6]);
  assert.throws(() => joinSounds([new ArrayBuffer(60)]), /strange sound/);
});

test("Clara comes first, then the other Canadian and natural ones. Male and other languages are left out", () => {
  const voices = [
    { name: "Microsoft Ravi - English (India)", lang: "en-IN" },
    { name: "Microsoft Zira - English (United States)", lang: "en-US" },
    { name: "Microsoft Aria Online (Natural) - English (United States)", lang: "en-US" },
    { name: "Microsoft Linda - English (Canada)", lang: "en-CA" },
    { name: "Microsoft Sylvie - French (Canada)", lang: "fr-CA" },
    { name: "Microsoft Clara Online (Natural) - English (Canada)", lang: "en-CA" },
  ];
  assert.deepEqual(rankVoices(voices).map(voiceLabel), ["Clara, Canada", "Linda, Canada", "Aria, United States", "Zira, United States"]);
});
