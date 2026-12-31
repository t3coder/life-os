// Loads the pictures of the 3D objects.
//
// The objects were made in Blender. Blender took photos of each one from many sides:
//   ring:   photos all the way around, from one height
//   tilted: photos from above and below, for when you tip the object over
// Every photo has a grey twin that says how far away each pixel is (its depth).
// painter.js uses the two together to show the object from any angle.

import { openPack } from "./pack.js";
import { RAD, combine, rotateX, rotateZ } from "./rotation.js";

// The tilted photos: [how many degrees up or down, how many photos around]
const TILTED = [[-76, 5], [-38, 12], [38, 12], [76, 5]];
const MORE_TILTED = [...TILTED, [57, 8], [-57, 8], [23, 12], [-14, 12]]; // for hollow and thin things

// How each object was photographed. These numbers must match the Blender camera.
// distance: camera to object. size: how big it is. height: how many degrees the camera looked down
const PERSON = {
  distance: 9.5, size: 1, height: 5, lens: 18 / 142, shape: 0.62, count: 36, tilted: [...TILTED, [21, 12], [-16, 12]],
};
const CAMERAS = {
  person: PERSON,
  woman: PERSON,
  clock: { distance: 9.2, size: 1, height: 0 },
  book: { distance: 10.12, size: 1.1, height: 10 },
  dumbbell: { distance: 9.384, size: 1.02, height: 12 },
  ball: { distance: 9.2, size: 1, height: 6 },
  bowl: { distance: 9.476, size: 1.03, height: 38, tilted: [[-76, 5], [-38, 12], [0, 12], [76, 5]] },
  lamp: { distance: 9.2, size: 1, height: 8, tilted: MORE_TILTED },
  controller: { distance: 9.2, size: 1, height: 10 },
  // The other sports (see sportLooks.js)
  basketball: { distance: 9.2, size: 1, height: 6 },
  volleyball: { distance: 9.2, size: 1, height: 6 },
  tennis: { distance: 9.2, size: 1, height: 6 },
  cricket: { distance: 9.568, size: 1.04, height: 8 },
  badminton: { distance: 9.384, size: 1.02, height: 8, tilted: MORE_TILTED },
  tabletennis: { distance: 9.568, size: 1.04, height: 8 },
  hockey: { distance: 9.568, size: 1.04, height: 8 },
  stopwatch: { distance: 9.568, size: 1.04, height: 8 },
  goggles: { distance: 9.384, size: 1.02, height: 12, tilted: MORE_TILTED },
  wheel: { distance: 9.2, size: 1, height: 8, tilted: MORE_TILTED },
  chess: { distance: 9.568, size: 1.04, height: 12 },
  yoga: { distance: 9.568, size: 1.04, height: 12 },
  golf: { distance: 9.568, size: 1.04, height: 6 },
  compass: { distance: 9.568, size: 1.04, height: 8 },
  medal: { distance: 9.384, size: 1.02, height: 8 },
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

// In these files the depth of a photo comes right after it: photo, depth, photo, depth...
async function openPhotos(fileName) {
  const { getPicture } = await openPack(fileName);
  return { getPhoto: (i) => getPicture(i * 2), getDepth: (i) => getPicture(i * 2 + 1) };
}

class PhotoSet {
  constructor(name) {
    this.name = name;
    this.camera = { ...DEFAULTS, ...CAMERAS[name] };
    this.count = this.camera.count; // how many photos the ring has
    this.angles = Array.from({ length: this.count }, (_, i) => rotateZ((i * 2 * Math.PI) / this.count));
    this.tiltedAngles = this.camera.tilted.flatMap(([degrees, around]) =>
      Array.from({ length: around }, (_, i) =>
        combine(rotateX((degrees - this.camera.height) * RAD), rotateZ((i * 2 * Math.PI) / around))
      )
    );

    this.first = null; // one picture, so there is something to see straight away
    this.ring = null; // the photos all the way around, once they have loaded
    this.tilted = null; // the photos from above and below, once they have loaded
    this.images = []; // only for browsers without WebGL

    this.listeners = new Set(); // who to tell when new pictures arrive
    loadImage(`${FOLDER}${name}.webp`).then((image) => {
      this.first = image;
      this.tellListeners();
    });
  }

  tellListeners() {
    this.listeners.forEach((listener) => listener());
  }

  loadRing() {
    this.ringRequest ??= openPhotos(`${this.name}-ring.bin`).then((pack) => {
      this.ring = pack;
      this.tellListeners();
    }).catch(() => {
      this.ringRequest = undefined; // it failed, so the next call may try again
    });
    return this.ringRequest;
  }

  // The photos from above and below. Only needed once you tip an object over
  loadTilted() {
    this.tiltedRequest ??= openPhotos(`${this.name}-tilted.bin`).then((pack) => {
      this.tilted = pack;
      this.tellListeners();
    }).catch(() => {
      this.tiltedRequest = undefined;
    });
    return this.tiltedRequest;
  }

  // Without WebGL there is nothing between two photos. This gives back the one nearest to an angle
  getNearest(angle) {
    const wanted = ((Math.round((angle / 360) * this.count) % this.count) + this.count) % this.count;
    if (this.ring && this.images[wanted] === undefined) {
      this.images[wanted] = null; // it is on its way
      const address = URL.createObjectURL(this.ring.getPhoto(wanted));
      loadImage(address).then((image) => {
        URL.revokeObjectURL(address);
        this.images[wanted] = image;
        this.tellListeners();
      });
    }
    return this.images[wanted];
  }
}

// Every object is loaded once and then shared, however many times it is on the page
const sets = new Map();

export function getPhotos(name) {
  if (!sets.has(name)) sets.set(name, new PhotoSet(name));
  return sets.get(name);
}
