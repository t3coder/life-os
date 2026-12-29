// The photos of the clock have no hands. They are drawn on top, so the clock shows the real time

const HOUR = "M-1.1 6L-.8 -10C-3.6 -11.5 -3.6 -16 0 -18.4C3.6 -16 3.6 -11.5 .8 -10L1.1 6ZM0 -11.6C1.5 -12.6 1.5 -14.6 0 -15.8C-1.5 -14.6 -1.5 -12.6 0 -11.6ZM-.5 -18L0 -23.5L.5 -18Z";
const MINUTE = "M-.95 7L-.7 -17C-2.6 -18.2 -2.6 -21.4 0 -23.4C2.6 -21.4 2.6 -18.2 .7 -17L.95 7ZM0 -18.3C1.1 -19 1.1 -20.8 0 -21.6C-1.1 -20.8 -1.1 -19 0 -18.3ZM-.45 -23L0 -31.5L.45 -23Z";
const SECOND = "M-.28 9L.28 9L.2 -31L-.2 -31Z";

const DRAWING = `
  <svg viewBox="-50 -50 100 100">
    <defs>
      <linearGradient id="hand-metal" x1="0" x2="1">
        <stop offset="0" stop-color="var(--hand-1)"/><stop offset=".5" stop-color="var(--hand-2)"/><stop offset="1" stop-color="var(--hand-3)"/>
      </linearGradient>
    </defs>
    <path class="hour" fill="url(#hand-metal)" fill-rule="evenodd" d="${HOUR}"/>
    <path class="minute" fill="url(#hand-metal)" fill-rule="evenodd" d="${MINUTE}"/>
    <path class="second" fill="var(--hand-second)" d="${SECOND}"/>
    <circle r="2.1" fill="var(--hand-second)"/><circle r=".9" fill="var(--hand-3)"/>
  </svg>`;

export class ClockHands {
  constructor(box) {
    this.element = document.createElement("div");
    this.element.className = "clock-hands";
    this.element.innerHTML = DRAWING;
    this.element.style.visibility = "hidden"; // until the clock itself has loaded
    box.append(this.element);
    this.tick();
  }

  // Tips the hands together with the clock. "width" is how wide the clock is on the page
  follow(rotation, width) {
    const r = rotation.map((n) => n.toFixed(5));
    // The browser's y points down and its z points at you, so the 9 numbers move to other places
    const matrix = [r[0], -r[6], -r[3], 0, -r[2], r[8], r[5], 0, -r[1], r[7], r[4], 0, 0, 0, 0, 1];
    this.element.style.transform = `perspective(${width * 3.61}px) matrix3d(${matrix})`;
  }

  // At the start of every second, but only if you can see the clock
  tick() {
    this.timer = setTimeout(() => this.tick(), 1000 - (Date.now() % 1000));
    if (this.isOnScreen()) this.setTime();
  }

  setTime() {
    const now = new Date();
    const second = now.getSeconds();
    if (second === this.second && now - this.setAt < 1000) return; // they are right already
    this.second = second;
    this.setAt = now;
    const minute = now.getMinutes() + second / 60;
    const hour = (now.getHours() % 12) + minute / 60;
    const turn = (name, degrees) =>
      this.element.querySelector(`.${name}`).setAttribute("transform", `rotate(${degrees})`);
    turn("hour", hour * 30); // 360 degrees / 12 hours
    turn("minute", minute * 6); // 360 degrees / 60 minutes
    turn("second", second * 6);
  }

  isOnScreen() {
    if (document.hidden || this.element.closest("[inert]")) return false;
    const { width, right, bottom, left, top } = this.element.getBoundingClientRect();
    return width > 0 && right > 0 && bottom > 0 && left < window.innerWidth && top < window.innerHeight;
  }

  remove() {
    clearTimeout(this.timer);
    this.element.remove();
  }
}
