import assert from "node:assert/strict";
import { test } from "node:test";
import { createListener } from "./recorder.js";

// Lets the listener hear a list of [loudness, milliseconds]. Gives back when it stopped, in milliseconds
function play(listener, parts) {
  let time = 0;
  for (const [loudness, length] of parts) {
    for (let i = 0; i < length; i += 50) {
      time += 50;
      if (listener.hear(loudness)) return time;
    }
  }
  return null;
}

test("the mic stops 1.5 seconds after you stop talking, and not in a short pause", () => {
  const listener = createListener(1500);
  assert.equal(play(listener, [[0.001, 500], [0.1, 1000], [0.001, 1400], [0.1, 500], [0.001, 5000]]), 4900);
  assert.equal(listener.hasHeardVoice(), true);
});

test("you can choose how long the silence is", () => {
  assert.equal(play(createListener(3000), [[0.001, 500], [0.1, 1000], [0.001, 9000]]), 4500);
});

test("the mic waits while you haven't started talking", () => {
  const listener = createListener(1500);
  assert.equal(play(listener, [[0.001, 5000], [0.1, 1000], [0.001, 5000]]), 7500);
  assert.equal(listener.hasHeardVoice(), true);
});

test("a short word is enough", () => {
  const listener = createListener(1500);
  play(listener, [[0.001, 300], [0.1, 250], [0.001, 3000]]);
  assert.equal(listener.hasHeardVoice(), true);
});

test("the mic never records longer than 30 seconds", () => {
  const listener = createListener(1500);
  const talking = Array.from({ length: 100 }, () => [[0.1, 1000], [0.005, 100]]).flat();
  assert.equal(play(listener, [[0.001, 50], ...talking]), 30000);
});

test("saying nothing is not a message, also with a fan or a mouse click", () => {
  for (const room of [0.0001, 0.02]) {
    const listener = createListener(1500);
    assert.equal(play(listener, [[room, 50], [0.3, 100], [room, 20000]]), 8000);
    assert.equal(listener.hasHeardVoice(), false);
  }
});

test("a voice is heard above a noisy fan", () => {
  const listener = createListener(1500);
  play(listener, [[0.02, 300], [0.12, 800], [0.02, 3000]]);
  assert.equal(listener.hasHeardVoice(), true);
});

test("a fan that starts while you talk doesn't keep the mic on", () => {
  const time = play(createListener(1500), [[0.004, 500], [0.1, 1000], [0.02, 20000]]);
  assert.ok(time > 2000 && time < 9000, `${time}`);
});
