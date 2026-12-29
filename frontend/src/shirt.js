// The name and number on the back of the shirt. They are saved in this browser only

import { setShirt } from "./object3d/painter.js";
import { getSpinner } from "./object3d/Spinner.js";

const FONT = '"Big Shoulders Display", Impact, sans-serif';
const DEFAULT = { name: "RAJAT", number: "10" };

export function getShirt() {
  try {
    return { ...DEFAULT, ...JSON.parse(localStorage.getItem("shirt")) };
  } catch {
    return DEFAULT; // nothing saved, or the browser doesn't allow it
  }
}

export function saveShirt(shirt) {
  try {
    localStorage.setItem("shirt", JSON.stringify(shirt));
  } catch {
    // Private windows can refuse to save. The shirt still changes until you close the page
  }
}

// Writes the name and number in white on an empty picture, and puts that on the 3D shirt
export function printShirt({ name, number }) {
  const picture = document.createElement("canvas");
  picture.width = 768;
  picture.height = 768;
  const page = picture.getContext("2d");
  page.fillStyle = "#fff";
  page.textAlign = "center";

  // A long name gets smaller letters, so it always fits between the shoulders
  const text = name.toUpperCase();
  page.font = `900 165px ${FONT}`;
  const width = page.measureText(text).width;
  if (width > 660) page.font = `900 ${(165 * 660) / width}px ${FONT}`;
  page.fillText(text, 384, 170);

  page.font = `900 560px ${FONT}`;
  page.fillText(number, 384, 660);

  setShirt(picture);
  getSpinner(document.querySelector(".home-person .object3d"))?.redraw();
}
