// How a football moves. A place is [to the right, away from you, up] in metres, and times are in seconds.
// This file knows nothing about the page, so ballPhysics.test.js can check it

export const RADIUS = 0.112;
const GRAVITY = 9.81;

const KEEPS = 0.74; // a bounce keeps this much of the speed
const SLOWEST = 0.35; // slower than this, it stops bouncing and rolls
const STEP = 0.004; // a bounce is worked out in steps this small

// The speed that brings the ball from one place to another in an exact time, while gravity pulls on it
export function speedTo(from, to, time) {
  return from.map((start, i) => (to[i] - start) / time + (i === 2 ? (GRAVITY * time) / 2 : 0));
}

// How long a ball is in the air if it goes this much up, and down again
export const flightTime = (rise) => Math.sqrt((8 * rise) / GRAVITY);

// How long until a flying ball comes down to this height. null if it never gets there
export function timeUntil(height, { place, speed }) {
  const rest = speed[2] ** 2 + 2 * GRAVITY * (place[2] - height);
  return rest < 0 ? null : (speed[2] + Math.sqrt(rest)) / GRAVITY;
}

// Moves the ball through the air. This is exact, so one big step ends in the same place as a hundred small ones
export function fly({ place, speed }, time) {
  for (const i of [0, 1, 2]) place[i] += speed[i] * time;
  place[2] -= (GRAVITY * time * time) / 2;
  speed[2] -= GRAVITY * time;
}

// Moves a ball that nobody kicks. It bounces on the floor and against the two sides, and then it rolls.
// getFloor(place) says how high the floor is there. Gives back true if it bounced
export function bounce(ball, time, getFloor, left, right) {
  const { place, speed } = ball;
  const steps = Math.ceil(time / STEP);
  let hasBounced = false;
  for (let i = 0; i < steps; i++) {
    fly(ball, time / steps);
    const lowest = getFloor(place) + RADIUS;
    if (place[2] <= lowest && speed[2] <= 0) {
      place[2] = lowest;
      const isRolling = speed[2] > -SLOWEST;
      hasBounced ||= !isRolling;
      speed[2] = isRolling ? 0 : -speed[2] * KEEPS;
      speed[0] *= isRolling ? Math.exp((-0.55 * time) / steps) : 0.94;
      speed[1] *= 0.9;
    }
    const isAtSide = (place[0] < left + RADIUS && speed[0] < 0) || (place[0] > right - RADIUS && speed[0] > 0);
    if (isAtSide) speed[0] *= -0.7;
  }
  place[0] = Math.max(left + RADIUS, Math.min(right - RADIUS, place[0]));
  return hasBounced;
}
