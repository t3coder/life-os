// One clock for everything that moves on the page.
// On every frame (about 60 times a second), first things are moved and then they are drawn

const movers = new Set();
const drawers = new Set();
let running = false;
let last = 0;

function frame(now) {
  if (movers.size + drawers.size === 0) {
    running = false;
    return;
  }
  requestAnimationFrame(frame);

  // Milliseconds since the last frame. Never more than 60, so nothing jumps after a pause
  const passed = Math.min(60, Math.max(1, now - last));
  last = now;
  if (document.hidden) return; // nobody is looking at this tab
  movers.forEach((move) => move(passed));
  drawers.forEach((draw) => draw(passed));
}

// Both give back a function that stops it again, which is what useEffect wants for its cleanup
function register(group, callback) {
  group.add(callback);
  if (!running) {
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }
  return () => group.delete(callback);
}

export const onMove = (callback) => register(movers, callback);
export const onDraw = (callback) => register(drawers, callback);

// Some people switch off animations, in Settings or on their computer, because motion makes them ill.
// public/look.js says it on the page. Every file that imports this always sees the newest value
const wantsLessMotion = () => document.documentElement.dataset.motion === "less";
export let LESS_MOTION = wantsLessMotion();
window.addEventListener("look", () => {
  LESS_MOTION = wantsLessMotion();
});
