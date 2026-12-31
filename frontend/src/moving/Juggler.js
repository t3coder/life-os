// He keeps a football in the air, and you can grab the ball and throw it.
//
// Pictures 0 to 19: a kick with his right foot. 20 to 39: with his left foot. 40 to 46: his head turns, to follow the ball.
// The ball is not in his pictures. It is drawn on top, and it moves by the laws of physics (ballPhysics.js)

import { Actor, openPictures } from "./Actor.js";
import { RADIUS, bounce, flightTime, fly, speedTo, timeUntil } from "./ballPhysics.js";

const KICK = 20; // pictures in one kick
const HIT = 10; // in this one his foot hits the ball
const PER_SECOND = 25;
const LOOK = { first: 40, count: 7, middle: 3 };

// Where the middle of the ball is when each foot hits it, and how high he kicks it, in metres
const FEET = { R: [-0.382, -0.224, 0.441], L: [-0.041, -0.454, 0.441] };
const TOP = 1.02;

const ROLLING = 30; // pictures of the ball for one turn: 0 to 29 forwards, 30 to 59 sideways
const BALL_ZOOM = 1.25; // there is a small empty edge around those
const LOST_AFTER = 1.5; // seconds. Then he gets a new ball
const GONE_AFTER = 7; // seconds. Then the old one is taken away

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const makeBall = (place) => ({ place, speed: [0, 0, 0], turned: 0, rolled: 0, turning: 0, age: 0 });
const getFloor = ([x, y]) => (Math.hypot(x, y) < 0.52 ? 0 : -0.05); // he stands on a round plate of 5 cm

export class Juggler extends Actor {
  constructor(box, options) {
    super(box, { ...options, name: "man-football", cut: { left: 14, top: 70, width: 510, height: 875 } });
    this.clock = 0; // seconds
    this.ball = null;
    this.lost = []; // balls that got away
    this.next = null; // { foot, at }: which foot hits the ball next, and when
    this.last = null; // the kick before that, because his leg still has to come down
    this.kicks = 0;
    this.loose = 0; // for how many seconds nobody has the ball
    this.look = LOOK.middle;

    // You grab this small round element, and not the canvas. So on a phone you can still scroll next to the ball
    this.handle = document.createElement("span");
    this.handle.className = "ball-handle";
    box.append(this.handle);
    this.listen();
  }

  async load(name) {
    const [, balls] = await Promise.all([super.load(name), openPictures("football-rolling.bin")]);
    this.balls = balls;
  }

  destroy() {
    super.destroy();
    this.handle.remove();
  }

  close() {
    super.close();
    this.balls?.forEach((picture) => picture.close());
    this.balls = null;
  }

  // ---------- The camera, the same one as in Blender ----------
  // It was 9.5 metres away, looked down 5 degrees, and aimed at 0.92 metres above the plate

  // From a place in metres to a place on the canvas. scale is how many pixels a metre is there
  project([x, y, z]) {
    const slope = (5 * Math.PI) / 180;
    const back = y + Math.cos(slope) * 9.5;
    const up = z - 0.92 - Math.sin(slope) * 9.5;
    const depth = back * Math.cos(slope) - up * Math.sin(slope);
    const scale = (142 / 18 / depth) * (this.height / 2);
    return {
      x: this.width / 2 + x * scale,
      y: this.height / 2 - (back * Math.sin(slope) + up * Math.cos(slope)) * scale,
      scale,
    };
  }

  // The other way around: which place is under this point of the canvas, as far away as y
  toPlace(pageX, pageY, y) {
    const low = this.project([0, y, 1]);
    const high = this.project([0, y, 2]);
    return [(pageX - low.x) / low.scale, y, 1 + (pageY - low.y) / (high.y - low.y)];
  }

  // Where the canvas ends on the left and on the right, in metres, as far away as y
  getSides(y) {
    return [this.toPlace(0, 0, y)[0], this.toPlace(this.width, 0, y)[0]];
  }

  // ---------- Kicking ----------

  // The ball is at his foot now, so it goes up and to the next foot
  kick() {
    const { foot } = this.next;
    const other = foot === "R" ? "L" : "R";
    const nextFoot = Math.random() < 0.8 ? other : foot;
    const rise = (TOP - FEET[foot][2]) * (0.94 + Math.random() * 0.12); // no kick is exactly like another
    const time = flightTime(rise);
    this.ball.place = [...FEET[foot]];
    this.ball.speed = speedTo(FEET[foot], FEET[nextFoot], time);
    this.ball.turning = -(1.5 + Math.random() * 3);
    this.last = this.next;
    this.next = { foot: nextFoot, at: this.last.at + time };
    this.onCount?.((this.kicks += 1));
  }

  // Can he reach a loose ball with a foot when it comes down? Then he will. Gives back true if he can
  tryToReach() {
    const { ball } = this;
    let best = null;
    for (const [foot, place] of Object.entries(FEET)) {
      const time = timeUntil(place[2], ball);
      if (time === null || time < 0.3) continue;
      const miss = Math.abs(ball.place[0] + ball.speed[0] * time - place[0]);
      if (miss < 0.34 && (!best || miss < best.miss)) best = { foot, time, miss };
    }
    if (!best) return false;
    ball.speed = speedTo(ball.place, FEET[best.foot], best.time);
    this.next = { foot: best.foot, at: this.clock + best.time };
    return true;
  }

  // A new ball falls from above
  dropBall() {
    if (this.ball) this.lost.push(this.ball);
    const foot = pick(["R", "L"]);
    const [x, y, z] = FEET[foot];
    const from = Math.max(2.4, this.toPlace(0, -60, y)[2]);
    this.ball = makeBall([x, y, from]);
    this.next = { foot, at: this.clock + flightTime((from - z) * 4) / 2 };
    this.last = null;
    this.loose = 0;
    this.onCount?.((this.kicks = 0));
  }

  move(seconds) {
    this.clock += seconds;
    if (!this.ball) this.dropBall();
    this.lost.forEach((ball) => {
      this.roll(ball, seconds);
      ball.age += seconds;
    });
    this.lost = this.lost.filter((ball) => ball.age < GONE_AFTER);

    const { ball } = this;
    if (this.isHeld) return;
    if (this.next) {
      ball.turned += ball.turning * seconds;
      const rest = this.next.at - (this.clock - seconds); // until his foot hits it
      if (rest > seconds) return fly(ball, seconds);
      this.kick();
      return fly(ball, seconds - rest);
    }
    this.loose += seconds;
    const hasBounced = this.roll(ball, seconds);
    if (hasBounced && this.tryToReach()) return;
    if (this.loose > LOST_AFTER) this.dropBall();
  }

  // A ball that nobody kicks. The sides are where the canvas ends
  roll(ball, seconds) {
    const before = ball.place[0];
    const hasBounced = bounce(ball, seconds, getFloor, ...this.getSides(ball.place[1]));
    ball.rolled += (ball.place[0] - before) / RADIUS;
    return hasBounced;
  }

  // ---------- Drawing ----------

  // A kick takes 0.8 seconds. If the next one comes sooner, his legs go faster
  getPicture() {
    const { next, last, clock } = this;
    const gap = next && last ? next.at - last.at : 1;
    const faster = Math.max(1, (2 * HIT) / PER_SECOND / gap);
    for (const one of [next, last]) {
      if (!one) continue;
      const n = Math.floor(HIT + (clock - one.at) * faster * PER_SECOND);
      if (n >= 0 && n < KICK) {
        this.look = LOOK.middle;
        return (one.foot === "R" ? 0 : KICK) + n;
      }
    }
    if (next || !this.ball) return 0; // he waits until the ball comes down

    // The ball is somewhere else, so he looks at it
    const wanted = Math.max(0, Math.min(LOOK.count - 1, LOOK.middle + (this.ball.place[0] + 0.2) * 2.6));
    this.look += Math.max(-0.35, Math.min(0.35, wanted - this.look));
    return LOOK.first + Math.round(this.look);
  }

  draw() {
    this.drawPerson(this.getPicture());
    const balls = this.ball ? [...this.lost, this.ball] : [];
    balls.forEach((ball) => this.drawShadow(ball));
    balls.forEach((ball) => this.drawBall(ball));
    if (!this.ball) return;
    const { x, y } = this.project(this.ball.place);
    this.handle.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
  }

  getOpacity({ age }) {
    return Math.min(1, (GONE_AFTER - age) / 1.5); // it fades at the end
  }

  // The higher the ball, the bigger and lighter its shadow
  drawShadow(ball) {
    const { pen } = this;
    const [x, y, z] = ball.place;
    const floor = getFloor(ball.place);
    const up = Math.max(0, z - floor - RADIUS);
    const at = this.project([x, y, floor]);
    const wide = RADIUS * at.scale * (0.92 + up * 0.5);
    const shade = pen.createRadialGradient(0, 0, 0, 0, 0, wide);
    shade.addColorStop(0, `rgba(0, 0, 0, ${(0.6 / (1 + up * 1.7)) * this.getOpacity(ball)})`);
    shade.addColorStop(1, "rgba(0, 0, 0, 0)");
    pen.save();
    pen.translate(at.x, at.y);
    pen.scale(1, 0.2); // flat, like the floor
    pen.fillStyle = shade;
    pen.fillRect(-wide, -wide, wide * 2, wide * 2);
    pen.restore();
  }

  drawBall(ball) {
    const { pen } = this;
    const { x, y, scale } = this.project(ball.place);
    const half = RADIUS * scale * BALL_ZOOM;
    const isKicked = ball === this.ball && (this.next || this.isHeld);
    const turns = (isKicked ? ball.turned : ball.rolled) / (2 * Math.PI);
    const n = ((Math.round(turns * ROLLING) % ROLLING) + ROLLING) % ROLLING;
    pen.globalAlpha = this.getOpacity(ball);
    pen.drawImage(this.balls[isKicked ? n : ROLLING + n], x - half, y - half, half * 2, half * 2);
    pen.globalAlpha = 1;
  }

  // ---------- Your finger or mouse ----------

  listen() {
    const { handle } = this;
    let before = null; // { place, time, speed }: where your finger was a moment ago

    const findPlace = (event) => {
      const area = this.box.getBoundingClientRect();
      const [, y] = this.ball.place;
      const [x, , z] = this.toPlace(event.clientX - area.left, Math.max(0, event.clientY - area.top), y);
      const [left, right] = this.getSides(y);
      const inside = Math.max(left + RADIUS, Math.min(right - RADIUS, x)); // you can't pull it out of the picture
      return [inside, y, Math.max(getFloor([inside, y]) + RADIUS, z)];
    };

    handle.addEventListener("pointerdown", (event) => {
      if (event.button || !this.ball) return;
      handle.setPointerCapture(event.pointerId); // keep following, also outside the ball
      this.isHeld = true;
      this.next = this.last = null;
      before = { place: findPlace(event), time: event.timeStamp, speed: [0, 0] };
    });

    handle.addEventListener("pointermove", (event) => {
      if (!this.isHeld) return;
      const place = findPlace(event);
      const passed = Math.max(4, event.timeStamp - before.time) / 1000;
      // The speed is an average of the last few moves
      const [side, up] = before.speed;
      const speed = [
        side * 0.55 + ((place[0] - before.place[0]) / passed) * 0.45,
        up * 0.55 + ((place[2] - before.place[2]) / passed) * 0.45,
      ];
      before = { place, time: event.timeStamp, speed };
      this.ball.place = [...place];
    });

    const letGo = (event) => {
      if (!this.isHeld) return;
      this.isHeld = false;
      const [side, up] = event.timeStamp - before.time > 90 ? [0, 0] : before.speed; // you stopped before letting go
      const slower = Math.min(1, 9 / Math.max(0.01, Math.hypot(side, up))); // never faster than 9 metres a second
      this.ball.speed = [side * slower, 0, up * slower];
      this.loose = 0;
      this.kicks = 0;
      this.tryToReach();
    };
    handle.addEventListener("pointerup", letGo);
    handle.addEventListener("pointercancel", letGo);
  }
}
