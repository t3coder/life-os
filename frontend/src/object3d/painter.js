// Draws an object at any angle, using the photos nearest to that angle.
//
// How it works:
//   1. Each photo is stretched over a fine net, like cloth.
//   2. The depth picture pushes every point of the net to its real distance. Now the flat photo has a shape.
//   3. The net is turned from the photo's angle to the angle we want.
//   4. That is done for the 2 to 4 nearest photos, and the results are mixed into one picture.
// So 32 photos are enough to turn smoothly, with no steps between them.
//
// It runs on the graphics card (WebGL), because it moves about 60,000 points for every photo.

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
  uniform float tipped;          // 0 when the photo is almost at the right angle already
  varying vec2 photoPoint;
  varying vec3 onObject;
  varying float trust;

  float depthAt(vec2 p) {
    return camera.x - 1.6 * camera.y + texture2D(depthPhoto, p).r * 3.2 * camera.y;
  }

  void main() {
    photoPoint = point;
    float depth = depthAt(point);

    // A big jump in depth means the net is stretched over a hole. Trust those points less
    float jump = max(
      max(abs(depthAt(point + vec2(gap.x, 0.0)) - depth), abs(depthAt(point - vec2(gap.x, 0.0)) - depth)),
      max(abs(depthAt(point + vec2(0.0, gap.y)) - depth), abs(depthAt(point - vec2(0.0, gap.y)) - depth))
    ) / (2.0 * camera.x * lens.y * gap.y);
    float least = mix(0.12, 0.06, smoothstep(6.0, 12.0, jump));
    trust = mix(1.0, max(least, 1.0 / (1.0 + jump * jump * 0.55)), tipped);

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
  varying vec2 photoPoint;
  varying vec3 onObject;
  varying float trust;

  void main() {
    vec4 color = texture2D(photo, photoPoint);
    if (color.a < 0.02) discard;

    // Print the name on the back, between the shoulders, but only where the cloth is orange
    if (hasShirt > 0.5 && onObject.y > 0.0 && abs(onObject.x) < 0.17) {
      vec2 print = vec2(0.5 - onObject.x / 0.34, (onObject.z - 0.21) / 0.34);
      if (print.y > 0.0 && print.y < 1.0 && color.r > color.b * 1.5) {
        float ink = texture2D(shirt, print).a * smoothstep(0.0, 0.03, onObject.y);
        color.rgb = mix(color.rgb, vec3(0.98, 0.96, 0.93) * min(1.0, color.r * 1.1), ink);
      }
    }

    // While the object is tilted, the see-through part carries how much to trust this pixel
    if (tilting > 0.5) {
      if (color.a < 0.45) discard;
      color = color / color.a * trust;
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

const MIX_PIXEL = `
  precision highp float;
  uniform sampler2D layer0, layer1, layer2, layer3;
  uniform vec4 shares;           // how much each layer counts
  uniform vec2 pixel;
  uniform float tilting;
  varying vec2 spot;
  vec4 sum;
  float cover, total;

  void add(vec4 color, float share) {
    if (color.a < 0.002 || share < 0.00001) return;
    if (tilting < 0.5) {
      sum += color * share;
      cover = max(cover, color.a * min(1.0, share * 8.0));
      return;
    }
    float trust = color.a;
    total += share;
    sum += vec4(color.rgb / trust, 1.0) * share * trust * trust;
    cover = max(cover, max(
      min(1.0, share * 7.0) * smoothstep(0.062, 0.095, trust),
      min(1.0, share * 40.0) * smoothstep(0.2, 0.5, trust)
    ));
  }

  vec4 colorAt(vec2 p) {
    sum = vec4(0.0);
    cover = 0.0;
    total = 0.0;
    add(texture2D(layer0, p), shares.x);
    add(texture2D(layer1, p), shares.y);
    add(texture2D(layer2, p), shares.z);
    add(texture2D(layer3, p), shares.w);
    // If every near photo is stretched here, it is the inside of the object and not a hole, so fill it
    if (tilting > 0.5) cover = max(cover, smoothstep(0.55, 0.85, total));
    return sum.a < 0.0000001 ? vec4(0.0) : vec4(sum.rgb / sum.a * cover, cover);
  }

  void main() {
    // While tilted, look at 4 spots inside the pixel, so the edges are smooth
    gl_FragColor = tilting < 0.5 ? colorAt(spot) : 0.25 * (
      colorAt(spot + pixel * vec2(0.375, 0.125)) + colorAt(spot + pixel * vec2(-0.125, 0.375)) +
      colorAt(spot + pixel * vec2(-0.375, -0.125)) + colorAt(spot + pixel * vec2(0.125, -0.375))
    );
  }`;

// ---------- Choosing the photos ----------

// Turning on the spot: the photo just before this angle, and the one just after
function chooseFromRing(set, position, isReady) {
  const { count, angles, depths } = set;
  const whole = Math.floor(position);
  let first = ((whole % count) + count) % count;
  let second = (first + 1) % count;
  let share = position - whole; // 0 is all the first photo, 1 is all the second

  // While an object flies, don't stop to copy a new photo to the graphics card.
  // Use the ones that are already there, if they are close enough
  if (isReady && !(isReady(first) && isReady(second))) {
    const even = first - (first % 2);
    if (isReady(even) && isReady((even + 2) % count)) {
      share = (first - even + share) / 2;
      first = even;
      second = (even + 2) % count;
    }
  }

  // Still loading: use the nearest photos that have arrived
  if (!depths[first] || !depths[second]) {
    const step = [2, 4, 8].find((n) => {
      const before = first - (first % n);
      return depths[before] && depths[(before + n) % count];
    });
    if (!step) return null;
    const before = first - (first % step);
    share = (first - before + share) / step;
    first = before;
    second = (before + step) % count;
  }

  return [
    { index: first, tilted: false, angle: angles[first], share: 1 - share, difference: 0 },
    { index: second, tilted: false, angle: angles[second], share: share, difference: 0 },
  ];
}

// Tipped over: the 3 photos taken nearest to this side, and 1 more to fill in what they can't see
function chooseTilted(set, rotation, toCamera) {
  // Which side of the object faces the camera, now and in each photo
  const side = turnDirection(flip(rotation), toCamera);
  const choices = [];
  function consider(angle, index, tilted) {
    const photoSide = turnDirection(flip(angle), toCamera);
    const difference = Math.acos(Math.min(1, dot(side, photoSide))) + 0.002; // +0.002: never divide by 0
    choices.push({ index, tilted, angle, photoSide, difference });
  }
  set.angles.forEach((angle, i) => set.depths[i] && consider(angle, i, false));
  set.tiltedAngles.forEach((angle, i) => set.tiltedDepths[i] && consider(angle, i, true));
  if (choices.length < 4) return null;
  choices.sort((a, b) => a.difference - b.difference);

  // The nearer a photo is, the more it counts. A photo counts for nothing at the moment it gets
  // swapped for another one, so you never see it change
  const furthest = 1 / choices[3].difference;
  const near = choices.slice(0, 3);
  near.forEach((photo) => (photo.share = (1 / photo.difference - furthest) ** 2 + 0.0000001));
  const total = near[0].share + near[1].share + near[2].share;
  near.forEach((photo) => (photo.share /= total));

  // The filler is the next photo on the other side of where we are looking from
  if (near[0].difference > 0.03) {
    const step = (from, to) => from.map((n, i) => to[i] - n);
    const filler = choices.slice(3).find(
      (photo) => dot(step(near[0].photoSide, side), step(side, photo.photoSide)) > 0.02 * photo.difference
    );
    if (filler) near.push({ ...filler, share: 0.05 });
  }
  return near;
}

// ---------- The painter ----------

function createPainter() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl", {
    alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false,
  });
  if (!gl || gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) < 2) return null;

  function createProgram(pointCode, pixelCode) {
    const program = gl.createProgram();
    for (const [type, code] of [[gl.VERTEX_SHADER, pointCode], [gl.FRAGMENT_SHADER, pixelCode]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, "point");
    gl.linkProgram(program);

    // Where each "uniform" (a setting we send along) lives inside the program
    const settings = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const { name } = gl.getActiveUniform(program, i);
      settings[name] = gl.getUniformLocation(program, name);
    }
    return { program, settings };
  }

  const bend = createProgram(BEND_POINT, BEND_PIXEL);
  const mix = createProgram(MIX_POINT, MIX_PIXEL);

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
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !isDepth);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, format, gl.UNSIGNED_BYTE, picture);
    setSampling(gl.LINEAR);
    return texture;
  }

  // The graphics card has little memory, so it only keeps the photos used most recently
  const isSmallDevice = Math.min(screen.width, screen.height) < 700 || (navigator.deviceMemory || 8) <= 4;
  const most = isSmallDevice ? 64 : 150;
  const onCard = new Map();
  const keyOf = (set, index, tilted) => `${set.name}-${tilted ? "tilted" : "ring"}-${index}`;

  function getTextures(set, index, tilted) {
    const key = keyOf(set, index, tilted);
    let textures = onCard.get(key);
    if (textures) {
      onCard.delete(key); // take it out and put it back, so it moves to the end of the queue
      onCard.set(key, textures);
      return textures;
    }
    const photo = tilted ? set.tiltedPhotos[index] : set.photos[index];
    const depth = tilted ? set.tiltedDepths[index] : set.depths[index];
    textures = [createTexture(photo, false), createTexture(depth, true)];
    onCard.set(key, textures);
    if (onCard.size > most) {
      const [oldestKey, oldest] = onCard.entries().next().value;
      oldest.forEach((texture) => gl.deleteTexture(texture));
      onCard.delete(oldestKey);
    }
    return textures;
  }

  // Four layers to draw on. Each one holds one photo turned to the right angle
  const layers = [0, 1, 2, 3].map(() => ({
    frame: gl.createFramebuffer(), texture: gl.createTexture(), depth: gl.createRenderbuffer(),
  }));
  let layerWidth = 0;
  let layerHeight = 0;

  function growLayers(width, height) {
    if (width <= layerWidth && height <= layerHeight) return;
    layerWidth = Math.max(width, layerWidth);
    layerHeight = Math.max(height, layerHeight);
    canvas.width = layerWidth;
    canvas.height = layerHeight;
    gl.activeTexture(gl.TEXTURE3);
    for (const layer of layers) {
      gl.bindTexture(gl.TEXTURE_2D, layer.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, layerWidth, layerHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      setSampling(gl.LINEAR);
      gl.bindRenderbuffer(gl.RENDERBUFFER, layer.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, layerWidth, layerHeight);
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, layer.texture, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, layer.depth);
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
  function paint(target, set, angle, tilt, isFlying) {
    const { distance, size, height, lens, shape } = set.camera;
    const position = (angle / 360) * set.count;
    const turned = rotateZ(angle * RAD);
    const rotation = tilt ? combine(tilt, turned) : turned;
    const toCamera = [0, -Math.cos(height * RAD), Math.sin(height * RAD)];

    const isReady = isFlying ? (i) => onCard.has(keyOf(set, i, false)) : null;
    const chosen = tilt ? chooseTilted(set, rotation, toCamera) : chooseFromRing(set, position, isReady);
    if (!chosen) return false;
    const textures = chosen.map((photo) => getTextures(set, photo.index, photo.tilted));

    // Draw the layers 1.5 times bigger than needed, so the edges come out smooth
    const { width, height: tall } = target;
    const bigWidth = Math.ceil(width * 1.5);
    const bigHeight = Math.ceil(tall * 1.5);
    const columns = shape === 1 ? 240 : 158;
    const rows = shape === 1 ? 240 : 256;
    const net = getNet(columns, rows);
    growLayers(bigWidth, bigHeight);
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
    gl.uniform1f(bend.settings.hasShirt, shirtTexture && set.name === "person" ? 1 : 0);
    gl.uniform1f(bend.settings.tilting, tilt ? 1 : 0);
    bindTexture(2, shirtTexture);

    chosen.forEach((photo, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, layers[i].frame);
      gl.viewport(0, 0, bigWidth, bigHeight);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      bindTexture(0, textures[i][0]);
      bindTexture(1, textures[i][1]);
      // The graphics card reads the numbers column by column, so every rotation is flipped first
      gl.uniformMatrix3fv(bend.settings.turn, false, flip(combine(rotation, flip(photo.angle))));
      gl.uniformMatrix3fv(bend.settings.toObject, false, photo.angle);
      const degreesOff = photo.difference / RAD;
      gl.uniform1f(bend.settings.tipped, Math.min(1, Math.max(0, (degreesOff - 2.5) / 4)));
      gl.drawElements(gl.TRIANGLE_STRIP, net.length, gl.UNSIGNED_SHORT, 0);
    });

    // Mix the layers into one picture
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
    gl.viewport(0, 0, width, tall);
    gl.useProgram(mix.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, square);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    layers.forEach((layer, i) => {
      bindTexture(i, layer.texture);
      gl.uniform1i(mix.settings[`layer${i}`], i);
    });
    const shares = [0, 1, 2, 3].map((i) => chosen[i]?.share ?? 0);
    gl.uniform4f(mix.settings.shares, ...shares);
    gl.uniform1f(mix.settings.tilting, tilt ? 1 : 0);
    gl.uniform2f(mix.settings.pixel, 1.5 / layerWidth, 1.5 / layerHeight);
    gl.uniform2f(mix.settings.used, bigWidth / layerWidth, bigHeight / layerHeight);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Copy it onto the canvas you see on the page
    const page = target.getContext("2d");
    page.clearRect(0, 0, width, tall);
    page.drawImage(canvas, 0, layerHeight - tall, width, tall, 0, 0, width, tall);
    return true;
  }

  // Copies a photo to the graphics card before it is needed
  function prepare(set, index) {
    if (set.photos[index] && set.depths[index]) getTextures(set, index, false);
  }

  return { canvas, paint, prepare, hasRoom: !isSmallDevice };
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
    });
  }
  return painter;
}

// The name and number for the back of the shirt, as a canvas with white letters
export function setShirt(picture) {
  shirtPicture = picture;
}
