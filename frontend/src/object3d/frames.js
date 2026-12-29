// One clock for everything that moves on the page.
// On every frame (about 60 times a second), first things are moved and then they are drawn.
//
// It only runs while something moves. Every mover and drawer gives back true if it needs another
// frame. When nobody does, the clock stops, and the computer has nothing to do.
// Anything that can start a movement calls wake()

const movers = new Set();
const drawers = new Set();
const cleaners = new Set(); // these run when nothing has moved for a moment
let cleaning; // the timer for that
let running = false;
let isAwake = false; // true if wake() was called since the last frame
let last = 0;
let usualGap = 17; // how many milliseconds there usually are between two frames
let isBatteryLow = false;

// Is it hard for this device to keep up? Then the objects are drawn a little less sharp while they move
export const needsToSave = () => usualGap > 26 || isBatteryLow; // 26 ms is less than 40 frames a second

function frame(now) {
  // Milliseconds since the last frame. Never more than 60, so nothing jumps after a pause
  const passed = Math.min(60, Math.max(1, now - last));
  usualGap += (Math.min(100, now - last) - usualGap) * 0.05; // slowly, so one slow frame means nothing
  last = now;
  isAwake = false;
  let isMoving = false;
  movers.forEach((move) => (isMoving = move(passed) || isMoving));
  drawers.forEach((draw) => (isMoving = draw(passed) || isMoving));

  running = isMoving || isAwake;
  if (running) requestAnimationFrame(frame);
  else cleaning = setTimeout(() => cleaners.forEach((clean) => clean()), 1000);
}

// Starts the clock, if it isn't running yet. (The browser gives no frames to a tab in the background)
export function wake() {
  isAwake = true;
  if (running) return;
  running = true;
  clearTimeout(cleaning);
  last = performance.now();
  requestAnimationFrame(frame);
}

// Scrolling moves the objects, and so does a window that changes size.
// "true" means that this also hears the scrolling of the elements inside the page
window.addEventListener("scroll", wake, { capture: true, passive: true });
window.addEventListener("resize", wake);

// Both give back a function that stops it again, which is what useEffect wants for its cleanup
function register(group, callback) {
  group.add(callback);
  wake();
  return () => group.delete(callback);
}

export const onMove = (callback) => register(movers, callback);
export const onDraw = (callback) => register(drawers, callback);
export const onQuiet = (callback) => cleaners.add(callback);

// Not every browser tells how full the battery is
navigator.getBattery?.().then((battery) => {
  const update = () => (isBatteryLow = !battery.charging && battery.level <= 0.2);
  update();
  battery.addEventListener("levelchange", update);
  battery.addEventListener("chargingchange", update);
}).catch(() => {});

// Some people switch off animations, in Settings or on their computer, because motion makes them ill.
// public/look.js says it on the page. Every file that imports this always sees the newest value
const wantsLessMotion = () => document.documentElement.dataset.motion === "less";
export let LESS_MOTION = wantsLessMotion();
window.addEventListener("look", () => {
  LESS_MOTION = wantsLessMotion();
  wake();
});
