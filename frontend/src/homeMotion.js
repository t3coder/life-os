// Everything on the home page that moves while you scroll

import { onMove, wake } from "./object3d/frames.js";
import { between, limit } from "./object3d/motion.js";
import { getSpinner } from "./object3d/Spinner.js";

// Starts it, and gives back a function that stops it
export function startHomeMotion(home) {
  const word = home.querySelector(".home-word");
  const intro = home.querySelector(".home-intro");
  const personBox = home.querySelector(".home-person");
  const labels = [...home.querySelectorAll(".label")];
  const boxes = [...home.querySelectorAll(".box")];

  // The labels appear one after another, from his head down to his feet
  const fromTop = [...labels].sort((a, b) => a.dataset.top - b.dataset.top);

  let boxesArriveUntil = 0; // the time when the last box has finished sliding up

  // Gives back true if it needs another frame, also when you don't scroll
  const stopMoving = onMove(() => {
    if (home.inert) return; // another page is open
    const scrolled = home.scrollTop;
    const height = home.clientHeight;
    const width = home.clientWidth;
    const isWide = width > 640;

    // The person turns once around while you scroll past him
    const progress = limit(scrolled / (height * 2.3));
    if (scrolled < height * 3.3) {
      const person = getSpinner(personBox.querySelector(".object3d"));
      if (person) person.base = progress * 360;

      // First the big word and the intro make room
      const start = limit(progress / 0.3);
      word.style.transform = `translateY(${-start * 0.46 * height}px) scale(${1 + start * 0.15})`;
      word.style.opacity = 1 - start;
      intro.style.opacity = 1 - limit(progress / 0.14);
      intro.inert = progress > 0.12;
      personBox.style.transform = `scale(${between(1, width > 760 ? 0.94 : 1, start)})`;

      // Then the labels come in. Each one stands at its own height, with a line that points at him
      const personWidth = personBox.offsetWidth;
      const gap = isWide
        ? Math.min(personWidth * 0.5, width * 0.5 - 16 - Math.min(width * 0.27, 250))
        : width * 0.16 - 12;
      labels.forEach((label) => {
        const { top, reach } = label.dataset;
        label.classList.toggle("is-shown", progress > 0.2 + fromTop.indexOf(label) * 0.065);
        label.style.top = `${personBox.offsetTop + personBox.offsetHeight * top - 14}px`;
        label.style.setProperty("--gap", `${gap}px`);
        label.style.setProperty("--line", `${Math.max(20, personWidth * (0.5 - reach) - 24)}px`);
      });
    }

    // The objects in the boxes turn a little while you scroll
    boxes.forEach((box) => {
      const spinner = getSpinner(box.querySelector(".object3d"));
      if (!spinner?.visible) return;
      spinner.base = (0.35 - box.getBoundingClientRect().top / height) * 110;
    });
    return performance.now() < boxesArriveUntil;
  });

  // The page can also change by itself, for example when the letters have loaded
  const sizeWatcher = new ResizeObserver(wake);
  [home, personBox, home.querySelector(".home-boxes")].forEach((element) => sizeWatcher.observe(element));

  // Boxes slide up when they come into view
  const watcher = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting || entry.target.classList.contains("is-shown")) return;
      entry.target.classList.add("is-shown");
      boxesArriveUntil = performance.now() + 400;
      wake();
    });
  }, { root: home, rootMargin: "0px 0px -6% 0px" });
  home.querySelectorAll(".box, .wide-box").forEach((box) => watcher.observe(box));

  return () => {
    stopMoving();
    sizeWatcher.disconnect();
    watcher.disconnect();
  };
}
