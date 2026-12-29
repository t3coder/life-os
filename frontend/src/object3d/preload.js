// Gets the objects ready while nothing else is happening, so a click never has to wait for pictures

import { getPainter } from "./painter.js";
import { getPhotos } from "./photos.js";

// Waits until the browser has nothing to do
function quietMoment() {
  return new Promise((resolve) => {
    if (window.requestIdleCallback) window.requestIdleCallback(resolve, { timeout: 1500 });
    else setTimeout(resolve, 120); // Safari doesn't have requestIdleCallback
  });
}

export async function preload(names) {
  for (const name of names) {
    await quietMoment();
    const photos = getPhotos(name);
    await photos.loadRing();

    const painter = getPainter();
    if (!painter?.hasRoom) continue; // phones don't have memory for all of them at once
    for (let i = 0; i < photos.count; i += 2) {
      await quietMoment();
      painter.prepare(photos, i);
    }
  }
  if (getPainter()) getPhotos("person").loadTilted();
}
