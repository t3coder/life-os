// Gets objects ready before you need them, so a click doesn't have to wait

import { getPainter } from "./painter.js";
import { getPhotos } from "./photos.js";

// Waits until the browser has nothing to do
function quietMoment() {
  return new Promise((resolve) => {
    if (window.requestIdleCallback) window.requestIdleCallback(resolve, { timeout: 5000 });
    else setTimeout(resolve, 300); // Safari doesn't have requestIdleCallback
  });
}

// Loads the files of all the objects, but only when nothing else is happening.
// names: the object that you see now comes first
export async function preload(names) {
  if (navigator.connection?.saveData) return; // you asked your phone to use little data, so only load what you open
  for (const name of names) {
    await getPhotos(name).loadRing();
    await quietMoment();
  }
}

// Gets an object ready for a flight that turns it from one angle to another
export async function prepare(name, from, to) {
  const photos = getPhotos(name);
  await photos.loadRing();
  if (photos.ring) getPainter()?.prepare(photos, from, to);
}
