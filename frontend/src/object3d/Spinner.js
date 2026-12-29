// One 3D object on the page. It knows its angle, reacts to your finger or mouse, and draws itself.
//
// It can move in two ways:
//   turn: around its own standing line, like a record player. That is one number, in degrees
//   tilt: any other way. That needs a full 3D rotation. It is null while the object stands straight

import { ClockHands } from "./ClockHands.js";
import { LESS_MOTION, onDraw } from "./frames.js";
import { getPainter } from "./painter.js";
import { getPhotos } from "./photos.js";
import { NO_ROTATION, RAD, combine, rotateAround, rotateX, rotateZ, tidy } from "./rotation.js";

// After you drag something, the browser also sends a "click".
// This stops that click, so turning the ball doesn't open the Football page
let ignoreClicksUntil = 0;
window.addEventListener("click", (event) => {
  if (Date.now() < ignoreClicksUntil) {
    event.stopPropagation();
    event.preventDefault();
  }
}, true);

// So other files can find the spinner that belongs to an element
const spinners = new WeakMap();
export const getSpinner = (element) => spinners.get(element);

export class Spinner {
  constructor(box, { name, upright = false, onDouble } = {}) {
    this.box = box;
    this.upright = upright; // a person leans over, but never rolls sideways
    this.onDouble = onDouble; // runs on a double tap or a right click
    this.visible = true;

    this.angle = 0; // the angle now
    this.base = 0; // the angle the page wants, for example from scrolling
    this.own = 0; // how far you turned it yourself, on top of that
    this.speed = 0; // so it keeps turning for a moment after you let go
    this.tilt = null;
    this.lean = 0; // the same as tilt, but for upright objects
    this.tiltSpeed = [0, 0];
    this.held = false;
    this.settling = false; // true while it goes back to standing straight

    this.canvas = document.createElement("canvas");
    box.append(this.canvas);
    this.redraw = () => (this.changed = true);

    // Remember the width, because asking the browser for it on every frame is slow
    this.width = 0;
    this.sizeWatcher = new ResizeObserver(() => {
      this.width = box.offsetWidth;
      this.redraw();
    });
    this.sizeWatcher.observe(box);

    this.listening = new AbortController(); // lets us remove all the listeners at once
    this.listen();
    this.stopDrawing = onDraw((passed) => this.draw(passed));
    spinners.set(box, this);
    if (name) this.show(name);
  }

  // Choose which object to show
  show(name) {
    if (this.photos?.name === name) return;
    this.photos?.listeners.delete(this.redraw);
    this.photos = getPhotos(name);
    this.photos.listeners.add(this.redraw); // draw again when better photos have loaded
    this.standStraight();
    this.hands?.remove();
    this.hands = name === "clock" ? new ClockHands(this.box) : null;
  }

  destroy() {
    this.stopDrawing();
    this.sizeWatcher.disconnect();
    this.listening.abort();
    this.photos?.listeners.delete(this.redraw);
    this.hands?.remove();
    this.canvas.remove();
  }

  // ---------- Turning ----------

  get target() {
    return this.base + this.own;
  }

  turn(degrees) {
    this.own += degrees;
  }

  // Moving your finger sideways only turns it. As soon as you also move up or down it tips over,
  // and from then on it rolls like a ball under your finger
  roll(right, down) {
    if (!this.tilt) {
      this.upAndDown += down;
      const isWobble = Math.abs(this.upAndDown) < 4;
      if (isWobble || !this.photos.tiltedReady) return this.turn(right);
    }
    this.redraw();

    if (this.upright) {
      this.turn(right);
      this.lean += down * RAD;
      this.tilt = rotateX(this.lean);
      return;
    }
    if (!this.tilt) {
      this.tilt = NO_ROTATION;
      this.own = this.angle - this.base; // stop turning, start rolling
    }
    const step = combine(rotateZ(right * RAD), rotateX(down * RAD));
    this.tilt = tidy(combine(step, this.tilt));
  }

  // Slowly go back to standing straight
  settle() {
    this.tiltSpeed = [0, 0];
    this.settling = true;
  }

  // Stand straight right now
  standStraight() {
    this.tilt = null;
    this.lean = 0;
    this.upAndDown = 0;
    this.tiltSpeed = [0, 0];
    this.settling = false;
    this.redraw();
  }

  // ---------- Your finger or mouse ----------

  listen() {
    const { box } = this;
    const options = { signal: this.listening.signal };
    let last = null; // where your finger was a moment ago
    let start = null;
    let dragged = false;
    let lastTap = 0;

    box.addEventListener("pointerdown", (event) => {
      if (event.button) return; // only the main button turns things
      last = start = { x: event.clientX, y: event.clientY, time: event.timeStamp };
      dragged = false;
      this.held = true;
      this.speed = 0;
      this.tiltSpeed = [0, 0];
      this.upAndDown = 0;
      this.settling = false;
      box.setPointerCapture(event.pointerId); // keep following, also outside the box
      this.photos.loadRing();
      if (getPainter()) this.photos.loadTilted();
    }, options);

    box.addEventListener("pointermove", (event) => {
      if (!last) return;
      // Dragging across the whole box is half a turn
      const degrees = (180 / box.getBoundingClientRect().width) * (this.upright ? 0.6 : 1);
      const right = (event.clientX - last.x) * degrees;
      const down = getPainter() ? (event.clientY - last.y) * degrees : 0;
      const time = Math.max(1, event.timeStamp - last.time);
      this.roll(right, down);

      // The speed is an average of the last few moves
      this.speed = this.speed * 0.6 + (right / time) * 0.4;
      const [x, y] = this.tiltSpeed;
      this.tiltSpeed = [x * 0.6 + (right / time) * 0.4, y * 0.6 + (down / time) * 0.4];
      last = { x: event.clientX, y: event.clientY, time: event.timeStamp };
      if (Math.hypot(last.x - start.x, last.y - start.y) > 5) dragged = true;
    }, options);

    const letGo = (event) => {
      if (!last) return;
      const waited = event.timeStamp - last.time > 90; // you stopped before letting go
      if (waited || !dragged) {
        this.speed = 0;
        this.tiltSpeed = [0, 0];
      }
      this.held = false;
      last = null;
      if (dragged) {
        ignoreClicksUntil = Date.now() + 60;
      } else if (event.type === "pointerup") {
        const isDouble = event.timeStamp - lastTap < 340;
        lastTap = isDouble ? 0 : event.timeStamp;
        if (isDouble) this.onDouble?.();
      }
    };
    box.addEventListener("pointerup", letGo, options);
    box.addEventListener("pointercancel", letGo, options);

    box.addEventListener("contextmenu", (event) => {
      if (!this.onDouble) return;
      event.preventDefault();
      this.onDouble();
    }, options);
    box.addEventListener("dragstart", (event) => event.preventDefault(), options);
  }

  // ---------- Every frame ----------

  move(passed) {
    if (this.tilt) {
      const [x, y] = this.tiltSpeed;
      if (!this.held && Math.abs(x) + Math.abs(y) > 0.004) {
        this.roll(x * passed, y * passed);
        const slower = Math.exp(-passed / 520);
        this.tiltSpeed = [x * slower, y * slower];
      }
      if (this.settling) this.standUpABit(passed);
    } else if (!this.held && Math.abs(this.speed) > 0.004) {
      this.turn(this.speed * passed);
      this.speed *= Math.exp(-passed / 420);
    }

    // Follow the target softly instead of jumping to it
    const left = this.target - this.angle;
    const isThere = Math.abs(left) < 0.02 || LESS_MOTION;
    this.angle = isThere ? this.target : this.angle + left * (1 - Math.exp(-passed / 85));
  }

  standUpABit(passed) {
    const part = 1 - Math.exp(-passed / 150); // how much of the way to go in this frame
    this.redraw();

    if (this.upright) {
      // atan2 finds the shortest way back, also after leaning more than half a turn
      this.lean = Math.atan2(Math.sin(this.lean), Math.cos(this.lean)) * (1 - part);
      this.tilt = rotateX(this.lean);
      if (Math.abs(this.lean) < 0.004) this.standStraight();
      return;
    }
    // Any 3D rotation is one turn around one line. Find that line, and turn back around it
    const t = this.tilt;
    const angle = Math.acos(Math.max(-1, Math.min(1, (t[0] + t[4] + t[8] - 1) / 2)));
    if (angle < 0.006) return this.standStraight();
    let line = [t[7] - t[5], t[2] - t[6], t[3] - t[1]];
    let length = Math.hypot(...line);
    if (length < 0.0001) {
      line = [1, 0, 0]; // exactly upside down: any line works
      length = 1;
    }
    const [x, y, z] = line.map((n) => n / length);
    this.tilt = tidy(combine(rotateAround(x, y, z, -angle * part), t));
  }

  draw(passed) {
    if (!this.photos || !this.visible || !this.width) return;
    this.move(passed);

    if (this.hands) {
      this.hands.tick();
      this.hands.follow(combine(this.tilt ?? NO_ROTATION, rotateZ(this.angle * RAD)), this.width);
    }

    const painter = getPainter();
    const isSame = Math.abs(this.angle - this.drawnAngle) < 0.03 && painter === this.drawnBy;
    if (isSame && !this.changed) return;

    const { photos, count } = this.photos;
    const anyPhoto = photos.find(Boolean);
    if (!anyPhoto) return; // nothing has loaded yet
    this.changed = false;
    this.drawnAngle = this.angle;
    this.drawnBy = painter;
    if (this.hands) this.hands.element.style.visibility = "";

    // Sharp on good screens, but never much bigger than the photo itself
    const pixels = Math.round(this.width * Math.min(devicePixelRatio, 2));
    const width = Math.max(1, Math.min(Math.round(anyPhoto.naturalWidth * 1.3), pixels));
    const height = Math.round((width * anyPhoto.naturalHeight) / anyPhoto.naturalWidth);
    const { canvas } = this;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    if (painter?.paint(canvas, this.photos, this.angle, this.tilt, this.flying)) return;

    // The photos are still loading, or there is no WebGL: show the nearest photo as it is
    const wanted = ((Math.round((this.angle / 360) * count) % count) + count) % count;
    let nearest = wanted;
    for (let i = 1; i <= count && !photos[nearest]; i++) {
      const step = Math.ceil(i / 2) * (i % 2 ? 1 : -1); // +1, -1, +2, -2...
      nearest = (wanted + step + count * 2) % count;
    }
    const page = canvas.getContext("2d");
    page.clearRect(0, 0, width, height);
    page.drawImage(photos[nearest], 0, 0, width, height);
  }
}
