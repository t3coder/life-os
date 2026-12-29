// Loads the pictures of the 3D objects.
//
// The objects were made in Blender. Blender took photos of each one from many sides:
//   ring:   photos all the way around, from one height
//   tilted: photos from above and below, for when you tip the object over
// Every photo has a grey twin that says how far away each pixel is (its depth).
// painter.js uses the two together to show the object from any angle.

import { RAD, combine, rotateX, rotateZ } from "./rotation.js";

// The tilted photos: [how many degrees up or down, how many photos around]
const TILTED = [[-76, 5], [-38, 12], [38, 12], [76, 5]];

// How each object was photographed. These numbers must match the Blender camera.
// distance: camera to object. size: how big it is. height: how many degrees the camera looked down
const CAMERAS = {
  person: { distance: 9.5, size: 1, height: 5, lens: 18 / 142, shape: 0.62, count: 36, tilted: [...TILTED, [21, 12], [-16, 12]] },
  clock: { distance: 9.2, size: 1, height: 0 },
  book: { distance: 10.12, size: 1.1, height: 10 },
  dumbbell: { distance: 9.384, size: 1.02, height: 12 },
  ball: { distance: 9.2, size: 1, height: 6 },
  bowl: { distance: 9.476, size: 1.03, height: 38, tilted: [[-76, 5], [-38, 12], [0, 12], [76, 5]] },
  lamp: { distance: 9.2, size: 1, height: 8, tilted: [...TILTED, [57, 8], [-57, 8], [23, 12], [-14, 12]] },
  controller: { distance: 9.2, size: 1, height: 10 },
};
const DEFAULTS = { lens: 18 / 130, shape: 1, count: 32, tilted: TILTED };

const FOLDER = `${import.meta.env.BASE_URL}shots/`;

function loadImage(url) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
}

// One .bin file holds many pictures, so the browser asks for 1 file and not 64.
// It starts with how many there are and the size of each one. Then come the pictures:
// photo, depth, photo, depth... This gives back a function that opens picture number n
async function openPack(fileName) {
  const res = await fetch(FOLDER + fileName);
  if (!res.ok) throw new Error(`Could not load ${fileName}`);
  const file = await res.arrayBuffer();

  const [count] = new Uint32Array(file, 0, 1);
  const sizes = new Uint32Array(file, 4, count);
  const starts = [];
  let start = 4 + count * 4;
  for (const size of sizes) {
    starts.push(start);
    start += size;
  }

  return async (n) => {
    const picture = new Blob([file.slice(starts[n], starts[n] + sizes[n])], { type: "image/webp" });
    const url = URL.createObjectURL(picture);
    const image = await loadImage(url);
    URL.revokeObjectURL(url); // the image is loaded, so this memory can be freed
    return image;
  };
}

class PhotoSet {
  constructor(name) {
    this.name = name;
    this.camera = { ...DEFAULTS, ...CAMERAS[name] };
    this.count = this.camera.count; // how many photos the ring has

    this.photos = []; // the ring
    this.depths = [];
    this.angles = Array.from({ length: this.count }, (_, i) => rotateZ((i * 2 * Math.PI) / this.count));

    this.tiltedPhotos = []; // from above and below
    this.tiltedDepths = [];
    this.tiltedAngles = this.camera.tilted.flatMap(([degrees, around]) =>
      Array.from({ length: around }, (_, i) =>
        combine(rotateX((degrees - this.camera.height) * RAD), rotateZ((i * 2 * Math.PI) / around))
      )
    );
    this.tiltedReady = false;

    this.listeners = new Set(); // who to tell when new pictures arrive
    this.first = this.loadFirst();
  }

  tellListeners() {
    this.listeners.forEach((listener) => listener());
  }

  // One small picture, so there is something to see straight away
  async loadFirst() {
    const image = await loadImage(`${FOLDER}${this.name}.webp`);
    if (image && !this.photos[0]) this.photos[0] = image;
    this.tellListeners();
  }

  // The ring. It loads every 8th photo first, then every 4th, and so on.
  // That way it can already turn (a little roughly) while the rest is loading
  loadRing() {
    this.ring ??= this.first.then(async () => {
      const open = await openPack(`${this.name}-ring.bin`);
      for (const step of [8, 4, 2, 1]) {
        const waiting = [];
        for (let i = 0; i < this.count; i += step) {
          if (this.depths[i]) continue;
          waiting.push(
            Promise.all([this.photos[i] ?? open(i * 2), open(i * 2 + 1)]).then(([photo, depth]) => {
              if (!photo || !depth) return;
              this.photos[i] = photo;
              this.depths[i] = depth;
            })
          );
        }
        await Promise.all(waiting);
        this.tellListeners();
      }
    }).catch(() => {
      this.ring = undefined; // it failed, so the next call may try again
    });
    return this.ring;
  }

  // The photos from above and below. Only needed once you tip an object over
  loadTilted() {
    this.tilted ??= openPack(`${this.name}-tilted.bin`).then(async (open) => {
      await Promise.all(
        this.tiltedAngles.map(async (_, i) => {
          const [photo, depth] = await Promise.all([open(i * 2), open(i * 2 + 1)]);
          if (!photo || !depth) return;
          this.tiltedPhotos[i] = photo;
          this.tiltedDepths[i] = depth;
        })
      );
      this.tiltedReady = true;
      this.tellListeners();
    }).catch(() => {
      this.tilted = undefined;
    });
    return this.tilted;
  }
}

// Every object is loaded once and then shared, however many times it is on the page
const sets = new Map();

export function getPhotos(name) {
  if (!sets.has(name)) sets.set(name, new PhotoSet(name));
  return sets.get(name);
}
