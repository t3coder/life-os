// Tests for the football on the login page. Run them in the frontend folder:
//
//   npm test

import assert from "node:assert/strict";
import { test } from "node:test";
import { RADIUS, bounce, flightTime, fly, speedTo, timeUntil } from "./ballPhysics.js";

const flat = () => 0;
const isNear = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
const energy = ({ place, speed }) => 9.81 * place[2] + (speed[0] ** 2 + speed[1] ** 2 + speed[2] ** 2) / 2;

test("the ball gets to the other foot exactly in time", () => {
  const from = [-0.38, -0.22, 0.44];
  const to = [-0.04, -0.45, 0.44];
  const ball = { place: [...from], speed: speedTo(from, to, 0.7) };
  fly(ball, 0.7);
  to.forEach((wanted, i) => isNear(ball.place[i], wanted));
});

test("many small steps end in the same place as one big step", () => {
  const big = { place: [0, 0, 1], speed: [1, 2, 3] };
  const small = structuredClone(big);
  fly(big, 0.5);
  for (let i = 0; i < 100; i++) fly(small, 0.005);
  big.place.forEach((wanted, i) => isNear(small.place[i], wanted));
});

test("a kick goes as high as it should", () => {
  const time = flightTime(0.6);
  const ball = { place: [0, 0, 0.4], speed: speedTo([0, 0, 0.4], [0, 0, 0.4], time) };
  isNear(timeUntil(0.4, ball), time);
  fly(ball, time / 2);
  isNear(ball.place[2], 1);
  assert.equal(timeUntil(1.5, ball), null); // it never gets that high
});

test("a loose ball bounces, never gets extra energy and ends up lying still", () => {
  const ball = { place: [0, 0, 2], speed: [1.5, 0, 0] };
  let before = energy(ball);
  let bounces = 0;
  for (let i = 0; i < 1500; i++) {
    if (bounce(ball, 0.016, flat, -1, 1)) bounces += 1;
    assert.ok(ball.place[2] >= RADIUS - 1e-9, "it went through the floor");
    assert.ok(Math.abs(ball.place[0]) <= 1 - RADIUS + 1e-9, "it went through the side");
    assert.ok(energy(ball) <= before + 0.05, "it got energy from nowhere");
    before = energy(ball);
  }
  assert.ok(bounces > 4);
  isNear(ball.place[2], RADIUS);
  assert.ok(Math.abs(ball.speed[0]) < 0.01);
});
