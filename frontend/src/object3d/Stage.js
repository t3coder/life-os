// Moves the big object: from the home page to its own page, to the next part, and into the
// corner of the dashboard.
//
// React decides WHAT is on the screen. This file decides WHERE it is, on every frame.
// Each jump has one clock that goes from 0 to 1. The page, the colour, the object and the words
// all read that same clock, so they always move together.

import { PARTS } from "../parts.js";
import { getObject } from "../sportLooks.js";
import { FOOTBALL } from "../summary.js";
import { LESS_MOTION, onMove, wake } from "./frames.js";
import { between, betweenSizes, gentle, limit } from "./motion.js";
import { prepare } from "./preload.js";
import { RAD } from "./rotation.js";
import { Spinner, getSpinner } from "./Spinner.js";

// How long each jump takes, in milliseconds
const LENGTH = { open: 600, leave: 150, arrive: 300, home: 450 };

export class Stage {
  // home and page are the two big elements. onShow(part) tells React to show the words of that part
  constructor(home, page, onShow) {
    this.home = home;
    this.page = page;
    this.onShow = onShow;
    this.backdrop = page.querySelector(".part-backdrop");
    this.glow = page.querySelector(".part-glow");
    this.track = page.querySelector(".track");
    this.words = page.querySelector(".words");
    this.frontSlot = page.querySelector(".front-slot");
    this.cornerSlot = page.querySelector(".corner-slot");
    this.object = page.querySelector(".big-object");
    this.listening = new AbortController(); // lets us remove all the listeners at once
    this.track.addEventListener("scroll", () => this.measureAgain(), { signal: this.listening.signal, passive: true });
    this.listenForRest();

    this.spinner = new Spinner(this.object.querySelector(".object3d"), {
      onDouble: () => this.slide(this.slideNumber === 0 ? 1 : 0),
    });
    this.spinner.visible = false;

    this.part = null; // the part that is open
    this.sport = FOOTBALL; // your sport, because the object of Sports is different for each one
    this.jump = null; // the jump that is going on
    this.place = { x: 0, y: 0, size: 100 }; // where the object is now
    this.glowAt = { x: 0, y: 0 };
    page.hidden = true;
    this.stopMoving = onMove(() => this.move());
    // Measuring the page is slow, so while the object flies that only happens again after one of these
    this.restingPlace = null;
    this.measureAgain = () => {
      this.restingPlace = null;
      wake();
    };
    this.sizeWatcher = new ResizeObserver(this.measureAgain);
    [this.track, this.frontSlot, this.cornerSlot].forEach((element) => this.sizeWatcher.observe(element));
  }

  destroy() {
    this.stopMoving();
    this.sizeWatcher.disconnect();
    this.listening.abort();
    this.finishJump();
    this.spinner.destroy();
    this.home.inert = false;
    this.home.style.visibility = "";
  }

  // The object floats up and down a few times, and then it rests until you do something (see PartPage.css)
  listenForRest() {
    const float = this.object.querySelector(".float");
    const { signal } = this.listening;
    float.addEventListener("animationend", () => float.classList.add("is-resting"), { signal });
    for (const name of ["pointermove", "pointerdown", "wheel", "keydown"]) {
      window.addEventListener(name, () => float.classList.remove("is-resting"), { signal, passive: true });
    }
  }

  // ---------- Sliding sideways: the object, its dashboard, the overview ----------

  // 0 is the object, 1 is its dashboard and 2 is the overview
  get slideNumber() {
    return Math.round(this.track.scrollLeft / (this.track.clientWidth || 1));
  }

  slide(number, atOnce = false) {
    this.track.scrollTo({
      left: number * this.track.clientWidth,
      behavior: atOnce || LESS_MOTION ? "instant" : "smooth",
    });
  }

  // ---------- Going somewhere ----------

  // True while a jump is busy, so one flick of the wheel doesn't skip three parts
  get isBusy() {
    if (!this.jump) return false;
    return !(this.jump.kind === "arrive" && this.jump.time > 0.57);
  }

  // part: where to go, or null for the home page.
  // start: { button, view }, what you clicked and which slide to open. Both can be left out
  goTo(part, start = {}) {
    if (part === this.part) return;
    wake();
    this.finishJump(); // if something is still moving, put it in its place first
    const previous = this.part;
    this.part = part;
    if (!part) this.closeInto(previous);
    else if (!previous) this.open(part, start);
    else this.step(previous, part, start.view);
  }

  // The next dashboard starts at the top. --scrolled keeps the old cards in their place while they fade out
  scrollToTop() {
    this.page.querySelectorAll(".dashboard-body").forEach((body) => {
      body.style.setProperty("--scrolled", `${body.scrollTop}px`);
      body.scrollTop = 0;
    });
  }

  // Another sport, so Sports gets another object. If you see it right now, the new one turns in
  setSport(sport) {
    this.sport = sport;
    const { part, jump, spinner } = this;
    if (part?.id !== "sports" || jump || spinner.photos?.name === getObject(part, sport)) return;
    this.showObject(part, LESS_MOTION ? 0 : -70);
  }

  startJump(kind, details) {
    this.jump = { kind, time: 0, startedAt: null, waited: 0, ...details };
    this.restingPlace = null;
  }

  showObject(part, angle) {
    const { spinner } = this;
    const object = getObject(part, this.sport);
    spinner.show(object);
    spinner.standStraight();
    prepare(object, angle, 0);
    spinner.visible = true;
    spinner.speed = 0;
    spinner.own = 0;
    spinner.angle = angle;
  }

  // From the home page to a part
  open(part, { button, view = 0 }) {
    const { home, page, backdrop, track } = this;
    const from = button && !LESS_MOTION ? this.findStart(button, part) : null;
    this.showObject(part, from ? from.angle : LESS_MOTION ? 0 : -50);
    this.onShow(part);
    page.hidden = false;
    home.inert = true; // nothing on the home page can be clicked or reached with Tab now
    this.slide(view, true);
    track.focus({ preventScroll: true });

    if (!from) {
      // Nothing was clicked, for example after a refresh. Then the page just fades in
      if (!LESS_MOTION) page.animate({ opacity: [0, 1] }, 250);
      this.words.dataset.motion = "in";
      this.rest();
      return;
    }
    // The page moves towards what you clicked, while the object leaves it and flies to its own place
    home.style.transformOrigin = `${from.originX}px ${from.originY}px`;
    home.style.willChange = "transform, opacity";
    backdrop.style.opacity = track.style.opacity = 0;
    page.dataset.jumping = "";
    this.words.dataset.motion = "";
    if (from.box) from.box.style.opacity = 0; // the small one is now the big one
    this.startJump("open", { from });
  }

  // From one part to another. Without a view you stay on the same slide,
  // so from the Gym dashboard you go to the Food dashboard
  step(previous, part, view) {
    const direction = PARTS.indexOf(part) > PARTS.indexOf(previous) ? 1 : -1; // 1 is down, -1 is up
    this.page.style.setProperty("--direction", direction);
    if (view !== undefined) this.slide(view);
    else if (this.slideNumber === 2) this.slide(1); // the overview is the same for every part
    if (LESS_MOTION) {
      this.scrollToTop();
      this.showObject(part, 0);
      this.onShow(part);
      return;
    }
    this.spinner.turn(direction * 20);
    this.words.dataset.motion = "out";
    prepare(getObject(part, this.sport), -direction * 35, 0);
    // On the dashboards the cards fade straight into the next ones (see PartPage.css)
    if (this.slideNumber > 0) {
      this.scrollToTop();
      this.onShow(part);
    }
    this.startJump("leave", { direction, next: part });
  }

  // Back to the home page, into the box of the part
  closeInto(part) {
    const { home, page } = this;
    const box = home.querySelector(`.box[data-part="${part.id}"]`);
    const boxes = home.querySelector(".home-boxes");
    home.style.visibility = "";
    home.style.transform = "";
    home.inert = false;
    home.scrollTop = boxes.offsetTop + box.offsetTop - home.clientHeight * 0.3;
    home.focus({ preventScroll: true });
    if (LESS_MOTION) {
      this.rest();
      return;
    }

    const small = box.querySelector(".object3d");
    const place = small.getBoundingClientRect();
    const area = box.getBoundingClientRect();
    const to = { x: place.left, y: place.top, size: place.width, moveX: 0, moveY: 0, zoom: 1.08 };
    home.style.transformOrigin = `${area.left + area.width / 2}px ${area.top + area.height / 2}px`;
    small.style.opacity = 0;
    page.dataset.jumping = "";
    this.spinner.settle();
    this.spinner.own = getSpinner(small)?.target ?? 0;
    this.startJump("home", { to, from: { ...this.place } });
    this.zoomHome(1, to);
  }

  // Where the object starts its flight: from the small box, or from the person's hand
  findStart(button, part) {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const smallAngle = (angle) => ((((angle + 180) % 360) + 360) % 360) - 180; // between -180 and 180
    let start;

    if (button.matches(".label")) {
      const personBox = this.home.querySelector(".home-person .object3d");
      const person = getSpinner(personBox);
      const area = personBox.getBoundingClientRect();
      const [right, back, up, size] = part.spot;

      // Turn the spot together with the person, then look at it the way the camera did:
      // 9.5 metres away, a little from above, aimed 0.92 metres above the floor
      const turned = person.angle * RAD;
      const x = right * Math.cos(turned) - back * Math.sin(turned);
      const y = right * Math.sin(turned) + back * Math.cos(turned);
      const z = up - 0.92;
      const slope = 5 * RAD;
      const away = 9.5 + y * Math.cos(slope) - z * Math.sin(slope);
      const above = z * Math.cos(slope) + y * Math.sin(slope);
      const pixelsPerMetre = area.height / 2 / ((18 / 142) * away);

      const originX = area.left + area.width / 2 + x * pixelsPerMetre;
      const originY = area.top + area.height / 2 - above * pixelsPerMetre;
      const wide = size * pixelsPerMetre * 1.25;
      start = {
        x: originX - wide / 2, y: originY - wide / 2, size: wide, originX, originY,
        zoom: 1.2, fadeIn: true, angle: smallAngle(person.angle),
      };
    } else {
      const small = button.querySelector(".object3d");
      const place = small.getBoundingClientRect();
      const area = button.getBoundingClientRect();
      start = {
        x: place.left, y: place.top, size: place.width,
        originX: area.left + area.width / 2, originY: area.top + area.height / 2,
        zoom: 1.1, box: small, angle: smallAngle(getSpinner(small)?.angle ?? 0),
      };
    }
    // How far the home page moves, so what you clicked comes to the middle
    start.moveX = (width / 2 - start.originX) * 0.55;
    start.moveY = (height / 2 - start.originY) * 0.55;
    return start;
  }

  // Everything back to normal after a jump
  rest() {
    const { home, page, backdrop, track, part } = this;
    home.style.transform = home.style.opacity = home.style.willChange = "";
    home.style.visibility = part ? "hidden" : "";
    backdrop.style.opacity = track.style.opacity = "";
    delete page.dataset.jumping;
    home.querySelectorAll(".box .object3d").forEach((small) => (small.style.opacity = ""));
    this.object.style.opacity = "";
    if (!part) {
      page.hidden = true;
      this.spinner.visible = false;
    } else {
      this.setSport(this.sport); // it can have changed during the jump
      this.prepareNeighbours(part);
    }
  }

  // Gets the next and the previous object ready, for the angles that they fly in with
  prepareNeighbours(part) {
    const place = PARTS.indexOf(part);
    for (const direction of [1, -1]) {
      const next = PARTS[place + direction];
      if (next) prepare(getObject(next, this.sport), -direction * 35, 0);
    }
  }

  // Ends the jump right now, in the place where it was going
  finishJump() {
    const { jump } = this;
    if (!jump) return;
    this.jump = null;
    if (jump.kind === "leave") {
      this.showObject(jump.next, 0);
      this.onShow(jump.next);
    }
    this.words.dataset.motion = "in";
    this.rest();
  }

  // ---------- Every frame ----------

  // Gives back true while it jumps
  move() {
    if (this.page.hidden) return false;
    if (this.jump) this.runClock();
    const { jump } = this;

    if (!jump) this.restingPlace = null;
    const rest = (this.restingPlace ??= this.findRestingPlace());
    let { x, y, size } = rest;
    let opacity = 1;

    if (jump) {
      const { time } = jump;
      const height = window.innerHeight;
      if (jump.kind === "open") {
        const { from } = jump;
        const k = gentle(time);
        this.zoomHome(k, from);
        // It leaves together with the page, then curves to its own place
        const grow = 1 + (from.zoom - 1) * k * 0.6;
        const startX = from.originX + from.moveX * k + (from.x - from.originX) * grow;
        const startY = from.originY + from.moveY * k + (from.y - from.originY) * grow;
        x = between(startX, x, k);
        y = between(startY, y, k) - Math.sin(Math.PI * k) * height * 0.035;
        size = betweenSizes(from.size, size, k);
        if (from.fadeIn) opacity = limit(time / 0.16);
        this.spinner.angle = between(from.angle, 0, gentle(limit(time * 1.02))) + this.spinner.own;
        if (time > 0.56 && this.words.dataset.motion !== "in") this.words.dataset.motion = "in";
      } else if (jump.kind === "home") {
        const k = gentle(time);
        this.zoomHome(1 - k, jump.to);
        x = between(jump.from.x, jump.to.x, k);
        y = between(jump.from.y, jump.to.y, k);
        size = betweenSizes(jump.from.size, jump.to.size, k);
      } else if (jump.kind === "leave") {
        y -= jump.direction * time * time * height * 0.04;
        opacity = 1 - time * time;
        size *= 1 - 0.04 * time;
      } else if (jump.kind === "arrive") {
        const k = 1 - (1 - time) ** 4;
        y += jump.direction * (1 - k) * height * 0.04;
        opacity = Math.min(1, time * 2.6);
        size *= 0.96 + 0.04 * k;
      }
    }

    // The element keeps one size and is scaled, because that is much faster than resizing it
    const { object, glow } = this;
    if (Math.abs((this.objectSize ?? 0) - rest.fullSize) > 0.5) {
      this.objectSize = rest.fullSize;
      object.style.width = object.style.height = `${rest.fullSize}px`;
    }
    object.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${size / this.objectSize})`;
    object.style.opacity = opacity;
    object.classList.toggle("is-small", rest.isSmall);
    if (jump?.kind !== "home") this.place = { x, y, size };

    // The coloured light follows the object, except while two objects swap places
    if (jump?.kind !== "leave" && jump?.kind !== "arrive") {
      this.glowAt = { x: x + size / 2, y: y + size / 2 };
    }
    glow.style.transform = `translate3d(${this.glowAt.x}px, ${this.glowAt.y}px, 0)`;

    if (jump && jump.time >= 1) this.endJump(jump);
    return Boolean(this.jump);
  }

  runClock() {
    const { jump } = this;
    if (jump.startedAt === null) {
      // The browser needs a moment to lay out the new page. Waiting 2 frames keeps the start smooth
      jump.waited += 1;
      if (jump.waited > 2 || jump.kind === "leave") jump.startedAt = performance.now();
    }
    const passed = jump.startedAt === null ? 0 : performance.now() - jump.startedAt;
    jump.time = limit(passed / LENGTH[jump.kind]);
  }

  endJump(jump) {
    if (jump.kind !== "leave") {
      this.jump = null;
      this.rest();
      return;
    }
    // The old object is gone. Swap the words and let the new one in
    this.showObject(jump.next, -jump.direction * 35);
    this.object.style.opacity = 0;
    this.onShow(jump.next);
    if (this.slideNumber === 0) this.scrollToTop();
    this.words.dataset.motion = "in";
    this.startJump("arrive", { direction: jump.direction });
  }

  // Zooms into the home page while it fades out. k is 0 on the home page and 1 inside the part
  zoomHome(k, { moveX, moveY, zoom }) {
    const { home, backdrop, track } = this;
    const scale = 1 + (zoom - 1) * k;
    home.style.transform = k > 0 ? `translate(${moveX * k}px, ${moveY * k}px) scale(${scale})` : "";
    home.style.opacity = 1 - limit((k - 0.25) / 0.5);
    backdrop.style.opacity = limit((k - 0.12) / 0.6);
    track.style.opacity = limit((k - 0.72) / 0.28);
  }

  // Where the object belongs when nothing jumps: big on the front, small in the corner of the
  // dashboard, or somewhere in between while you slide
  findRestingPlace() {
    const { track, frontSlot, cornerSlot } = this;
    const width = track.clientWidth || 1;
    const slid = track.scrollLeft;
    const t = limit(slid / width);
    const part = t * t * (3 - 2 * t);

    const front = frontSlot.getBoundingClientRect();
    const corner = cornerSlot.getBoundingClientRect();
    const fullSize = Math.min(front.width, front.height) * 1.12;
    const smallSize = corner.width * 1.08;
    // Where each place is when its own slide is in view
    const frontX = front.left + slid + front.width / 2 - fullSize / 2;
    const cornerX = corner.left - (width - slid) + corner.width / 2 - smallSize / 2;
    const frontY = front.top + front.height / 2 - fullSize / 2;
    const cornerY = corner.top + corner.height / 2 - smallSize / 2;
    return {
      x: between(frontX, cornerX, part) - Math.max(0, slid - width), // it leaves with the dashboard
      y: between(frontY, cornerY, part),
      size: between(fullSize, smallSize, part),
      isSmall: t > 0.99,
      fullSize,
    };
  }
}
