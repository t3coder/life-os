// Draws an object at any angle, using the photos nearest to that angle.
//
// How it works:
//   1. Each photo is stretched over a fine net, like cloth.
//   2. The depth picture pushes every point of the net to its real distance. Now the flat photo has a shape.
//   3. The net is turned from the photo's angle to the angle we want.
//   4. That is done for the nearest photos, and the results are mixed into one picture.
// So 32 photos are enough to turn smoothly, with no steps between them.
//
// A photo can't see behind an arm. There the net would be pulled into long stripes, so when an object
// is tipped over, the net is cut at those places. Photos from other sides then fill in what is missing.
//
// It runs on the graphics card (WebGL), because it moves about 60,000 points for every photo.

import { wake } from "./frames.js";
import { RAD, combine, dot, flip, rotateZ, turnDirection } from "./rotation.js";

// ---------- Programs for the graphics card (written in GLSL) ----------

// Steps 1 to 3. This part runs once for every point of the net
const BEND_POINT = `
  precision highp float;
  attribute vec2 point;          // a point of the net, from 0 to 1 across the photo
  uniform sampler2D depthPhoto;
  uniform vec2 camera;           // distance to the object, and the size of the object
  uniform vec2 lens;             // how wide the camera sees
  uniform vec2 slope;            // which way the camera looked down
  uniform vec2 gap;              // the space between two points of the net
  uniform mat3 turn;             // from the photo's angle to the angle we want
  uniform mat3 toObject;         // from the photo's angle to the object standing straight
  varying vec2 photoPoint;
  varying vec3 onObject;
  varying float jump;

  float depthAt(vec2 p) {
    return camera.x - 1.6 * camera.y + texture2D(depthPhoto, p).r * 3.2 * camera.y;
  }

  void main() {
    photoPoint = point;
    float depth = depthAt(point);

    // How steep the net is here. A big jump in depth means it is stretched over a hole
    jump = max(
      max(abs(depthAt(point + vec2(gap.x, 0.0)) - depth), abs(depthAt(point - vec2(gap.x, 0.0)) - depth)),
      max(abs(depthAt(point + vec2(0.0, gap.y)) - depth), abs(depthAt(point - vec2(0.0, gap.y)) - depth))
    ) / (2.0 * camera.x * lens.y * gap.y);

    // From a point on the flat photo to a point in 3D
    vec3 toCamera = vec3(0.0, -slope.y, slope.x);
    vec3 up = vec3(0.0, slope.x, slope.y);
    vec2 side = point * 2.0 - 1.0;
    vec3 spot = toCamera * (camera.x - depth) + vec3(side.x * depth * lens.x, 0.0, 0.0) + up * (side.y * depth * lens.y);
    onObject = toObject * spot;

    // Turn it, then look at it through the same camera again
    spot = turn * spot - toCamera * camera.x;
    float away = -dot(spot, toCamera);
    gl_Position = vec4(spot.x / lens.x, dot(spot, up) / lens.y, (away - camera.x) / (1.8 * camera.y) * away, away);
  }`;

// This part runs once for every pixel, and picks its colour
const BEND_PIXEL = `
  precision highp float;
  uniform sampler2D photo;
  uniform sampler2D shirt;       // the name and number, as white letters
  uniform float hasShirt;
  uniform float tilting;
  uniform float steepest;        // where the net is steeper than this, it is cut
  varying vec2 photoPoint;
  varying vec3 onObject;
  varying float jump;

  void main() {
    vec4 color = texture2D(photo, photoPoint);
    if (color.a < 0.02) discard;

    // Print the name on the back, between the shoulders, but only where the cloth is orange
    if (hasShirt > 0.5 && onObject.y > 0.0 && abs(onObject.x) < 0.17) {
      vec2 print = vec2(0.5 - onObject.x / 0.34, (onObject.z - 0.21) / 0.34);
      if (print.y > 0.0 && print.y < 1.0 && color.r > color.b * 1.5 && color.r > 0.4 * color.a) { // brown hair is darker
        float ink = texture2D(shirt, print).a * smoothstep(0.0, 0.03, onObject.y);
        color.rgb = mix(color.rgb, vec3(0.98, 0.96, 0.93) * min(1.0, color.r * 1.1), ink);
      }
    }

    // While the object is tilted, the see-through part carries how much to trust this pixel
    if (tilting > 0.5) {
      if (color.a < 0.45 || jump > steepest) discard;
      color = color / color.a * max(0.1, 1.0 / (1.0 + jump * jump * 0.55));
    }
    gl_FragColor = color;
  }`;

// Step 4: mix the layers
const MIX_POINT = `
  precision highp float;
  attribute vec2 point;
  uniform vec2 used;             // the part of the layers that was drawn on
  varying vec2 spot;
  void main() {
    spot = point * used;
    gl_Position = vec4(point * 2.0 - 1.0, 0.0, 1.0);
  }`;

// Standing straight: the photos before and after this angle are so alike that they can simply be mixed
const MIX_PIXEL = `
  precision highp float;
  uniform sampler2D layer0, layer1;
  uniform vec2 shares;           // how much each layer counts
  varying vec2 spot;
  void main() {
    vec4 a = texture2D(layer0, spot), b = texture2D(layer1, spot);
    vec4 sum = vec4(0.0);
    float cover = 0.0;
    if (a.a >= 0.002 && shares.x >= 0.00001) { sum += a * shares.x; cover = max(cover, a.a * min(1.0, shares.x * 8.0)); }
    if (b.a >= 0.002 && shares.y >= 0.00001) { sum += b * shares.y; cover = max(cover, b.a * min(1.0, shares.y * 8.0)); }
    gl_FragColor = sum.a < 0.0000001 ? vec4(0.0) : vec4(sum.rgb / sum.a * cover, cover);
  }`;

// Tipped over: every layer also knows how far away each pixel is. Only the layers that show the
// surface in front are mixed, so nothing from behind shines through.
// The same line is needed once for every layer, so JavaScript writes them
const LAYERS = 8;
const forEachLayer = (write) => Array.from({ length: LAYERS }, (_, i) => write(i)).join("\n    ");

const MIX_TILTED_PIXEL = `
  precision highp float;
  uniform sampler2D ${Array.from({ length: LAYERS }, (_, i) => `layer${i}, far${i}`).join(", ")};
  uniform float shares[${LAYERS}];
  uniform vec2 pixel;
  varying vec2 spot;
  vec4 sum;
  float front;

  void look(vec4 color, float far) {
    if (color.a > 0.002) front = min(front, far);
  }

  void add(vec4 color, float far, float share) {
    if (color.a < 0.002) return;
    float trust = color.a;
    float sameSurface = 1.0 - smoothstep(0.012, 0.024, far - front);
    sum += vec4(color.rgb / trust, 1.0) * share * trust * trust * sameSurface;
  }

  vec4 colorAt(vec2 p) {
    sum = vec4(0.0);
    front = 2.0;
    ${forEachLayer((i) => `vec4 color${i} = texture2D(layer${i}, p); float at${i} = texture2D(far${i}, p).r;`)}
    ${forEachLayer((i) => `if (shares[${i}] > 0.0) look(color${i}, at${i});`)}
    ${forEachLayer((i) => `if (shares[${i}] > 0.0) add(color${i}, at${i}, shares[${i}]);`)}
    return sum.a <= 0.0 ? vec4(0.0) : vec4(sum.rgb / sum.a, 1.0);
  }

  void main() {
    // Look at 4 spots inside the pixel, so the edges are smooth
    gl_FragColor = 0.25 * (
      colorAt(spot + pixel * vec2(0.375, 0.125)) + colorAt(spot + pixel * vec2(-0.125, 0.375)) +
      colorAt(spot + pixel * vec2(-0.375, -0.125)) + colorAt(spot + pixel * vec2(0.125, -0.375))
    );
  }`;

// ---------- Choosing the photos ----------

// The direction from the object to the camera, which looked down "height" degrees
const getCamera = (height) => [0, -Math.cos(height * RAD), Math.sin(height * RAD)];

// Both ways of choosing get two functions:
//   isReady(index, isTilted): is this photo on the graphics card?
//   want(index, isTilted): bring it there, because it is needed now or soon

// Turning on the spot: the photo just before this angle, and the one just after
function chooseFromRing(set, position, isReady, want) {
  const { count, angles } = set;
  const around = (n) => ((n % count) + count) % count;
  const whole = Math.floor(position);
  want(around(whole));
  want(around(whole + 1));

  // Is one of the two still on its way? Then use the nearest ones that are ready
  let before = whole;
  let after = whole + 1;
  while (!isReady(around(before)) && after - before <= 8) before -= 1;
  while (!isReady(around(after)) && after - before <= 8) after += 1;
  if (after - before > 8) return null; // too far apart to make one picture of them

  const share = (position - before) / (after - before); // 0 is all the first photo, 1 is all the second
  const first = around(before);
  const second = around(after);
  return [
    { layer: 0, index: first, tilted: false, angle: angles[first], share: 1 - share, difference: 0 },
    { layer: 1, index: second, tilted: false, angle: angles[second], share: share, difference: 0 },
  ];
}

// Tipped over: the 3 photos taken nearest to this side, and more from all around to fill in
// what those can't see
function chooseTilted(set, rotation, toCamera, most, isReady, want) {
  const best = chooseFrom(() => true, 8);
  best.forEach((photo) => want(photo.index, photo.tilted));
  // Is one of them still on its way? Then choose again, from the photos that are ready
  return best.every((photo) => isReady(photo.index, photo.tilted)) ? best : chooseFrom(isReady, 0);

  // canUse says which photos may be chosen. "early" is how many of the nearest ones to get ready already
  function chooseFrom(canUse, early) {
    // Which side of the object faces the camera, now and in each photo
    const side = turnDirection(flip(rotation), toCamera);
    const choices = [];
    function consider(angle, index, tilted) {
      const photoSide = turnDirection(flip(angle), toCamera);
      const difference = Math.acos(Math.min(1, dot(side, photoSide))) + 0.002; // +0.002: never divide by 0
      choices.push({ index, tilted, angle, photoSide, difference });
    }
    set.angles.forEach((angle, i) => canUse(i, false) && consider(angle, i, false));
    set.tiltedAngles.forEach((angle, i) => canUse(i, true) && consider(angle, i, true));
    if (choices.length < 4) return null;
    choices.sort((a, b) => a.difference - b.difference);
    choices.slice(0, early).forEach((photo) => want(photo.index, photo.tilted));

    // The nearer a photo is, the more it counts. A photo counts for nothing at the moment it gets
    // swapped for another one, so you never see it change
    const furthest = 1 / choices[3].difference;
    const near = choices.slice(0, 3);
    near.forEach((photo) => (photo.share = (1 / photo.difference - furthest) ** 2 + 0.0000001));
    const total = near[0].share + near[1].share + near[2].share;
    near.forEach((photo) => (photo.share /= total));

    // The fillers: look around the point we are looking from, like at a clock face, and take the 2
    // nearest photos from each direction. Those 2 share one layer. They count for so little that they
    // only show where the 3 near photos have nothing
    near.forEach((photo, i) => (photo.layer = i));
    const right = turnDirection(flip(rotation), [1, 0, 0]);
    const up = turnDirection(flip(rotation), [0, toCamera[2], -toCamera[1]]);
    const directions = most - near.length;
    const taken = Array(directions).fill(0);
    for (const photo of choices.slice(3)) {
      if (photo.difference > 80 * RAD) break;
      const clock = Math.atan2(dot(photo.photoSide, up), dot(photo.photoSide, right)) / (2 * Math.PI) + 0.5;
      const direction = Math.floor(clock * directions) % directions;
      if (taken[direction] === 2) continue;
      near.push({ ...photo, share: 0.00001, layer: 3 + direction, isSecond: taken[direction] === 1 });
      taken[direction] += 1;
    }
    return near;
  }
}

// ---------- The painter ----------

function createPainter() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", {
    alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false,
  });
  if (!gl || gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) < 2) return null;
  // Tipping over needs 2 pictures for each layer, and pictures that hold a distance
  if (gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) < LAYERS * 2 || !gl.getExtension("WEBGL_depth_texture")) return null;

  // Making a program takes a while. The browser does that in the background, until finishProgram asks for it
  function startProgram(pointCode, pixelCode) {
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, pointCode], [gl.FRAGMENT_SHADER, pixelCode]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, "point");
    gl.linkProgram(program);
    return program;
  }

  function finishProgram(program) {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const problems = gl.getAttachedShaders(program).map((shader) => gl.getShaderInfoLog(shader));
      throw new Error([gl.getProgramInfoLog(program), ...problems].join(" "));
    }
    // Where each "uniform" (a setting we send along) lives inside the program
    const settings = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const { name } = gl.getActiveUniform(program, i);
      settings[name] = gl.getUniformLocation(program, name);
    }
    return { program, settings };
  }

  const started = [startProgram(BEND_POINT, BEND_PIXEL), startProgram(MIX_POINT, MIX_PIXEL)];
  const [bend, mix] = started.map(finishProgram);

  // The program for tipping over is a big one, so nothing waits for it. Gives back true once it is ready
  // Some browsers can't tell if it is ready. Then they make it right away, and so does mustWait
  const background = gl.getExtension("KHR_parallel_shader_compile");
  let startedTilted = null;
  let mixTilted = null;
  function hasTiltedProgram(mustWait = !background) {
    startedTilted ??= startProgram(MIX_POINT, MIX_TILTED_PIXEL);
    if (!mixTilted && (mustWait || gl.getProgramParameter(startedTilted, background.COMPLETION_STATUS_KHR))) {
      mixTilted = finishProgram(startedTilted);
    }
    return mixTilted !== null;
  }

  // Two triangles that cover the whole picture, for the mixing step
  const square = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, square);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);

  // The net: its points, and the order in which to connect them
  const nets = {};
  function getNet(columns, rows) {
    const key = `${columns}x${rows}`;
    if (nets[key]) return nets[key];

    const points = new Float32Array((columns + 1) * (rows + 1) * 2);
    let next = 0;
    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++) {
        points[next++] = column / columns;
        points[next++] = row / rows;
      }
    }
    const order = [];
    for (let row = 0; row < rows; row++) {
      const here = row * (columns + 1);
      const above = here + columns + 1;
      for (let column = 0; column <= columns; column++) order.push(above + column, here + column);
      if (row < rows - 1) order.push(here + columns, above + columns + 1); // hop to the next row
    }

    const pointBuffer = gl.createBuffer();
    const orderBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pointBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, orderBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(order), gl.STATIC_DRAW);
    return (nets[key] = { pointBuffer, orderBuffer, length: order.length });
  }

  function setSampling(filter) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  }

  // Copies a picture to the graphics card
  function createTexture(picture, isDepth) {
    const texture = gl.createTexture();
    const format = isDepth ? gl.LUMINANCE : gl.RGBA; // depth is one grey number for each pixel
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); // these two only count for a canvas. Photos have it done already
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !isDepth);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, format, gl.UNSIGNED_BYTE, picture);
    setSampling(gl.LINEAR);
    return texture;
  }

  // ---------- Bringing photos to the graphics card ----------
  //
  // Opening a photo takes a few milliseconds, and the page would stop for that long. So the browser
  // opens them in the background, and until then the painter uses the photos that it has

  // The graphics card has little memory, so it only keeps the photos used most recently
  const isSmallDevice = Math.min(screen.width, screen.height) < 700 || (navigator.deviceMemory || 8) <= 4;
  const mostBytes = (isSmallDevice ? 80 : 180) * 1024 * 1024;
  const onCard = new Map(); // from "ball-ring-3" to its two textures
  let bytesOnCard = 0;
  let recent = []; // the names of the objects, the one used last comes first

  const onTheirWay = new Set();
  let queue = []; // photos to open, the last one goes first
  let opening = 0;
  let opened = []; // these are open, and wait to be copied

  const keyOf = (set, index, tilted) => `${set.name}-${tilted ? "tilted" : "ring"}-${index}`;

  function want(set, index, tilted) {
    const pack = tilted ? set.tilted : set.ring;
    const key = keyOf(set, index, tilted);
    if (!pack || onCard.has(key) || onTheirWay.has(key)) return;
    onTheirWay.add(key);
    queue.push({ key, set, photo: pack.getPhoto(index), depth: pack.getDepth(index) });
    // You turned so fast that the oldest ones are not needed any more
    queue.splice(0, queue.length - 40).forEach((old) => onTheirWay.delete(old.key));
    openNext();
  }

  async function openNext() {
    if (opening >= 6 || queue.length === 0) return;
    opening += 1;
    const next = queue.pop();
    try {
      const [photo, depth] = await Promise.all([
        createImageBitmap(next.photo, { imageOrientation: "flipY", premultiplyAlpha: "premultiply" }),
        createImageBitmap(next.depth, { imageOrientation: "flipY", premultiplyAlpha: "none" }),
      ]);
      opened.push({ ...next, photo, depth });
      if (opened.length === 1) requestAnimationFrame(copySome);
    } catch (error) {
      // This browser can't do it. Then you see the photos as they are
      console.warn("The objects can't turn smoothly in this browser:", error);
      painter = null;
      wake();
    }
    opening -= 1;
    openNext();
  }

  // Copies photos for at most 4 milliseconds, so the page keeps moving smoothly
  function copySome() {
    const start = performance.now();
    const changed = new Set();
    while (opened.length > 0 && performance.now() - start < 4) {
      const { key, set, photo, depth } = opened.shift();
      const bytes = photo.width * photo.height * 4 + depth.width * depth.height;
      onCard.set(key, { name: set.name, bytes, textures: [createTexture(photo, false), createTexture(depth, true)] });
      bytesOnCard += bytes;
      photo.close(); // free its memory
      depth.close();
      onTheirWay.delete(key);
      changed.add(set);
    }
    if (opened.length > 0) requestAnimationFrame(copySome);
    changed.forEach((set) => set.tellListeners());
  }

  function remove(key) {
    const { textures, bytes } = onCard.get(key);
    textures.forEach((texture) => gl.deleteTexture(texture));
    onCard.delete(key);
    bytesOnCard -= bytes;
  }

  function getTextures(set, index, tilted) {
    const key = keyOf(set, index, tilted);
    const photo = onCard.get(key);
    onCard.delete(key); // take it out and put it back, so it moves to the end of the queue
    onCard.set(key, photo);
    return photo.textures;
  }

  function remember(name) {
    if (recent[0] !== name) recent = [name, ...recent.filter((other) => other !== name)];
  }

  // Gets the photos between two angles ready before they are needed. step 2 takes every second photo
  function prepare(set, from, to, step = 1) {
    remember(set.name);
    const position = (angle) => (angle / 360) * set.count;
    const last = Math.ceil(position(Math.max(from, to)) / step) * step;
    for (let i = Math.floor(position(Math.min(from, to)) / step) * step; i <= last; i += step) {
      want(set, ((i % set.count) + set.count) % set.count, false);
    }
  }

  // Can this object be tipped over right now? If not, this gets the photos for it ready
  function canTilt(set, angle) {
    let isReady = hasTiltedProgram();
    if (!set.tilted) return false;
    const { height } = set.camera;
    chooseTilted(set, rotateZ(angle * RAD), getCamera(height), mostLayers, () => true, (index, tilted) => {
      want(set, index, tilted);
      isReady &&= onCard.has(keyOf(set, index, tilted));
    });
    return isReady;
  }

  // Frees the memory of the objects that are not on the screen, but keeps the last 3
  function tidyUp(onScreen, isTilting) {
    const others = recent.filter((name) => !onScreen.has(name));
    recent = [...onScreen, ...others.slice(0, 3)];
    hasTiltedProgram(); // this is a quiet moment, so a good one to start making it
    for (const [key, { name }] of onCard) if (!recent.includes(name)) remove(key);
    if (isTilting) return;
    // Only tipping over needs more than 2 layers
    for (const layer of layers.slice(2)) {
      if (!layer.width) continue;
      gl.deleteTexture(layer.texture);
      gl.deleteTexture(layer.far);
      layer.texture = layer.far = undefined;
      layer.width = layer.height = 0;
    }
  }

  // The layers to draw on. Each one holds one photo turned to the right angle, and how far away it is
  const layers = Array.from({ length: LAYERS }, () => ({ width: 0, height: 0 }));
  const mostLayers = isSmallDevice ? 6 : LAYERS;
  let layerWidth = 0;
  let layerHeight = 0;

  function growLayers(width, height, count) {
    layerWidth = Math.max(width, layerWidth);
    layerHeight = Math.max(height, layerHeight);
    if (canvas.width !== layerWidth || canvas.height !== layerHeight) {
      canvas.width = layerWidth;
      canvas.height = layerHeight;
    }
    gl.activeTexture(gl.TEXTURE3);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    for (const layer of layers.slice(0, count)) {
      if (layer.width === layerWidth && layer.height === layerHeight) continue;
      layer.width = layerWidth;
      layer.height = layerHeight;
      layer.frame ??= gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.frame);
      for (const [name, place, format, type, filter] of [
        ["texture", gl.COLOR_ATTACHMENT0, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR],
        ["far", gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT, gl.UNSIGNED_SHORT, gl.NEAREST],
      ]) {
        layer[name] ??= gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, layer[name]);
        gl.texImage2D(gl.TEXTURE_2D, 0, format, layerWidth, layerHeight, 0, format, type, null);
        setSampling(filter);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, place, gl.TEXTURE_2D, layer[name], 0);
      }
    }
  }

  let shirtTexture = null;
  let shirtOnCard = null; // the shirt picture that shirtTexture was made from

  function updateShirt() {
    if (shirtOnCard === shirtPicture) return;
    if (shirtTexture) gl.deleteTexture(shirtTexture);
    shirtTexture = shirtPicture && createTexture(shirtPicture, false);
    shirtOnCard = shirtPicture;
  }

  function bindTexture(slot, texture) {
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(gl.TEXTURE_2D, texture);
  }

  // Draws an object on "target", a normal 2D canvas.
  // angle: how far it has turned, in degrees. tilt: the 3D rotation on top of that, or null.
  // Gives back false if it can't, because the photos aren't here yet
  function paint(target, set, angle, tilt) {
    const { distance, size, height, lens, shape } = set.camera;
    remember(set.name);
    const position = (angle / 360) * set.count;
    const turned = rotateZ(angle * RAD);
    const rotation = tilt ? combine(tilt, turned) : turned;

    const isReady = (index, tilted) => onCard.has(keyOf(set, index, tilted));
    const wantIt = (index, tilted) => want(set, index, tilted);
    const chosen = tilt
      ? chooseTilted(set, rotation, getCamera(height), mostLayers, isReady, wantIt)
      : chooseFromRing(set, position, isReady, wantIt);
    if (!chosen) return false;
    if (tilt) hasTiltedProgram(true);
    const textures = chosen.map((photo) => getTextures(set, photo.index, photo.tilted));
    for (const key of onCard.keys()) {
      if (bytesOnCard <= mostBytes) break;
      remove(key); // the photos that weren't used for the longest time come first
    }

    // Draw the layers 1.5 times bigger than needed, so the edges come out smooth
    const { width, height: tall } = target;
    const bigWidth = Math.ceil(width * 1.5);
    const bigHeight = Math.ceil(tall * 1.5);
    const columns = shape === 1 ? 240 : 158;
    const rows = shape === 1 ? 240 : 256;
    const net = getNet(columns, rows);
    growLayers(bigWidth, bigHeight, 1 + Math.max(...chosen.map((photo) => photo.layer)));
    updateShirt();

    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(bend.program);
    gl.enableVertexAttribArray(0);
    gl.bindBuffer(gl.ARRAY_BUFFER, net.pointBuffer);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, net.orderBuffer);
    gl.uniform2f(bend.settings.camera, distance, size);
    gl.uniform2f(bend.settings.gap, 1 / columns, 1 / rows);
    gl.uniform2f(bend.settings.lens, lens * shape, lens);
    gl.uniform2f(bend.settings.slope, Math.sin(height * RAD), Math.cos(height * RAD));
    gl.uniform1i(bend.settings.photo, 0);
    gl.uniform1i(bend.settings.depthPhoto, 1);
    gl.uniform1i(bend.settings.shirt, 2);
    gl.uniform1f(bend.settings.hasShirt, shirtTexture && ["person", "woman"].includes(set.name) ? 1 : 0);
    gl.uniform1f(bend.settings.tilting, tilt ? 1 : 0);
    bindTexture(2, shirtTexture);

    chosen.forEach((photo, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, layers[photo.layer].frame);
      gl.viewport(0, 0, bigWidth, bigHeight);
      gl.clearColor(0, 0, 0, 0);
      if (!photo.isSecond) gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      bindTexture(0, textures[i][0]);
      bindTexture(1, textures[i][1]);
      // The graphics card reads the numbers column by column, so every rotation is flipped first
      gl.uniformMatrix3fv(bend.settings.turn, false, flip(combine(rotation, flip(photo.angle))));
      gl.uniformMatrix3fv(bend.settings.toObject, false, photo.angle);
      // A photo that is almost at the right angle doesn't stretch, so hardly anything has to be cut.
      // In one from far away a small bump already sticks out like a hair, so there more is cut
      const degreesOff = photo.difference / RAD;
      const steepest = Math.min(7, 1.6 / Math.sin(Math.min(photo.difference, 90 * RAD)));
      gl.uniform1f(bend.settings.steepest, steepest + 38 * Math.max(0, 1 - degreesOff / 4));
      gl.drawElements(gl.TRIANGLE_STRIP, net.length, gl.UNSIGNED_SHORT, 0);
    });

    // Mix the layers into one picture
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
    gl.viewport(0, 0, width, tall);
    const { program, settings } = tilt ? mixTilted : mix;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, square);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(settings.used, bigWidth / layerWidth, bigHeight / layerHeight);
    if (tilt) {
      // A layer that isn't used gets share 0, and shows the first picture so its slot isn't empty
      const shares = layers.map((_, i) => chosen.find((photo) => photo.layer === i)?.share ?? 0);
      layers.forEach((layer, i) => {
        const { texture, far } = shares[i] ? layer : layers[0];
        bindTexture(i * 2, texture);
        bindTexture(i * 2 + 1, far);
        gl.uniform1i(settings[`layer${i}`], i * 2);
        gl.uniform1i(settings[`far${i}`], i * 2 + 1);
      });
      gl.uniform1fv(settings["shares[0]"], shares);
      gl.uniform2f(settings.pixel, 1.5 / layerWidth, 1.5 / layerHeight);
    } else {
      bindTexture(0, layers[0].texture);
      bindTexture(1, layers[1].texture);
      gl.uniform1i(settings.layer0, 0);
      gl.uniform1i(settings.layer1, 1);
      gl.uniform2f(settings.shares, chosen[0].share, chosen[1].share);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Copy it onto the canvas you see on the page
    const page = target.getContext("2d");
    page.clearRect(0, 0, width, tall);
    page.drawImage(canvas, 0, layerHeight - tall, width, tall, 0, 0, width, tall);
    return true;
  }

  return { canvas, paint, prepare, canTilt, tidyUp };
}

// The whole page shares one painter. Browsers only allow a few of these
let painter;
let attempts = 0;
let shirtPicture = null;

export function getPainter() {
  if (painter === undefined) {
    attempts += 1;
    try {
      painter = createPainter();
    } catch (error) {
      console.warn("The objects can't turn smoothly in this browser:", error);
      painter = null;
    }
    // A laptop that sleeps can lose the graphics card for a moment. Start again when that happens
    painter?.canvas.addEventListener("webglcontextlost", () => {
      painter = attempts < 4 ? undefined : null;
      wake();
    });
  }
  return painter;
}

// The name and number for the back of the shirt, as a canvas with white letters
export function setShirt(picture) {
  shirtPicture = picture;
}
