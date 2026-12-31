// She lifts two dumbbells, first the one and then the other. Tap her, and she goes faster for a moment
//
// Picture 0: both arms are down. 1 to 18: her right arm goes up. 19 to 36: her left arm.
// Going down is the same pictures backwards

import { Actor } from "./Actor.js";

const STEPS = 18; // pictures for one arm
// How long each piece of one lift takes, in seconds. A good lift goes down slower than it goes up
const UP = 0.85, HOLD = 0.18, DOWN = 1.15, REST = 0.1;
const LIFT = UP + HOLD + DOWN + REST;
const FASTEST = 2.8; // times the normal speed

const gentle = (part) => part * part * (3 - 2 * part); // starts slowly and ends slowly

export class Lifter extends Actor {
  constructor(box, options) {
    super(box, { ...options, name: "woman-gym", cut: { left: 76, top: 70, width: 448, height: 875 } });
    this.time = 0; // of this lift
    this.arm = 0; // 0 is her right one
    this.lifts = 0;
    this.speed = 1;
    this.handleTap = () => {
      this.speed = FASTEST;
    };
    this.canvas.addEventListener("click", this.handleTap);
  }

  // You slide to her now, so she doesn't stand still
  begin() {
    if (this.level < 0.1) this.time = UP * 0.3;
  }

  move(seconds) {
    const before = this.time;
    this.time += seconds * this.speed;
    this.speed = 1 + (this.speed - 1) * Math.exp(-seconds / 4); // back to normal in a few seconds
    if (before < UP && this.time >= UP) this.onCount?.((this.lifts += 1)); // it is up, so it counts
    if (this.time >= LIFT) {
      this.time -= LIFT;
      this.arm = 1 - this.arm;
    }
  }

  // How high the dumbbell is, from 0 to 1
  get level() {
    const { time } = this;
    if (time < UP) return gentle(time / UP);
    if (time < UP + HOLD) return 1;
    return gentle(Math.max(0, 1 - (time - UP - HOLD) / DOWN));
  }

  draw() {
    const step = Math.round(this.level * STEPS);
    this.drawPerson(step === 0 ? 0 : this.arm * STEPS + step);
  }
}
