// Somebody who moves on the login page. Juggler.js (him) and Lifter.js (her) build on this.
//
// It works like a flip book: Blender made a picture of every moment, and this shows the right one at the right time.
// The canvas is wider than the person, so a ball has room to fly

import { onDraw } from "../object3d/frames.js";
import { openPack } from "../object3d/pack.js";

const WHOLE = { width: 620, height: 1000 }; // a picture as Blender made it. After that the empty edges were cut off

// Opens all the pictures of a file. size is how big they have to be, or nothing for the size that they have
export async function openPictures(fileName, size) {
  const pack = await openPack(fileName);
  const open = (n) => createImageBitmap(pack.getPicture(n), size);
  return Promise.all(Array.from({ length: pack.count }, (_, n) => open(n)));
}

export class Actor {
  // name: the file in public/shots. cut: which part of the whole picture is in it.
  // onCount runs with a number after every kick or lift, and onFail if the pictures can't be loaded
  constructor(box, { name, cut, onCount, onFail }) {
    this.box = box;
    this.cut = cut;
    this.onCount = onCount;
    this.pictures = null; // all of them, once they have loaded
    this.first = null; // the first one, so there is something to see straight away
    this.isVisible = true;

    this.canvas = document.createElement("canvas");
    this.pen = this.canvas.getContext("2d");
    box.append(this.canvas);
    this.measure();
    this.sizeWatcher = new ResizeObserver(() => this.measure());
    this.sizeWatcher.observe(box);
    this.screenWatcher = new IntersectionObserver(([entry]) => {
      this.isVisible = entry.isIntersecting;
      if (this.isVisible) this.start();
    });
    this.screenWatcher.observe(box);

    const first = new Image();
    first.onload = () => {
      this.first = first;
      if (!this.pictures) this.draw();
    };
    first.src = `${import.meta.env.BASE_URL}shots/${name}.webp`;
    this.load(name).then(
      () => (this.isGone ? this.close() : this.start()),
      () => this.isGone || onFail?.()
    );
  }

  async load(name) {
    // On a phone they are shown much smaller. Then smaller pictures are enough, and those use less memory
    const { cut, height, sharpness } = this;
    const shrink = Math.max(0.3, (height * sharpness * 1.2) / WHOLE.height);
    const size = { resizeWidth: Math.round(cut.width * shrink), resizeHeight: Math.round(cut.height * shrink), resizeQuality: "high" };
    this.pictures = await openPictures(`${name}.bin`, shrink < 0.8 ? size : undefined);
  }

  destroy() {
    this.isGone = true;
    this.stop?.();
    this.sizeWatcher.disconnect();
    this.screenWatcher.disconnect();
    this.canvas.remove();
    this.close();
  }

  // Gives the memory of the pictures back
  close() {
    this.pictures?.forEach((picture) => picture.close());
    this.pictures = null;
  }

  // The canvas has as many dots as the screen, so the picture is sharp
  measure() {
    this.width = this.box.offsetWidth;
    this.height = this.box.offsetHeight;
    this.sharpness = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.width * this.sharpness);
    this.canvas.height = Math.round(this.height * this.sharpness);
    this.pen.setTransform(this.sharpness, 0, 0, this.sharpness, 0, 0);
    this.pen.imageSmoothingQuality = "high"; // smooth edges, also when a picture is drawn much smaller
    if (this.first) this.draw();
  }

  // Runs on every frame, as long as you can see it. onDraw gives the milliseconds since the last one
  start() {
    if (this.isGone || !this.pictures) return;
    this.stop?.();
    this.stop = onDraw((passed) => {
      if (!this.isVisible || !this.width) return false;
      this.move(passed / 1000);
      this.draw();
      return true;
    });
  }

  // Clears the canvas and puts picture n in the middle
  drawPerson(n) {
    const { pen, cut, width, height } = this;
    const scale = height / WHOLE.height;
    const left = width / 2 + (cut.left - WHOLE.width / 2) * scale;
    pen.clearRect(0, 0, width, height);
    pen.drawImage(this.pictures?.[n] ?? this.first, left, cut.top * scale, cut.width * scale, cut.height * scale);
  }
}
