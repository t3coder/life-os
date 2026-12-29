// Small helpers for turning things in 3D.
//
// A rotation is a list of 9 numbers: a 3 by 3 grid, read row by row.
// x points right, y points away from you, and z points up.

export const RAD = Math.PI / 180; // multiply degrees by this to get radians

export const NO_ROTATION = [1, 0, 0, 0, 1, 0, 0, 0, 1];

// Tips something forwards or backwards
export function rotateX(angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}

// Turns something on the spot, like a record player
export function rotateZ(angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

// Turns something around any line. (x, y, z) is the direction of the line
export function rotateAround(x, y, z, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = 1 - c;
  return [
    c + x * x * k, x * y * k - z * s, x * z * k + y * s,
    y * x * k + z * s, c + y * y * k, y * z * k - x * s,
    z * x * k - y * s, z * y * k + x * s, c + z * z * k,
  ];
}

// Puts two rotations together: b happens first, then a
export function combine(a, b) {
  const result = [];
  for (let row = 0; row < 9; row += 3) {
    for (let col = 0; col < 3; col++) {
      result.push(a[row] * b[col] + a[row + 1] * b[3 + col] + a[row + 2] * b[6 + col]);
    }
  }
  return result;
}

// Swaps the rows and the columns. For a rotation, this is also the turn that undoes it
export function flip(m) {
  return [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
}

// Turns a direction, like [0, 0, 1], by a rotation
export function turnDirection(m, [x, y, z]) {
  return [
    m[0] * x + m[1] * y + m[2] * z,
    m[3] * x + m[4] * y + m[5] * z,
    m[6] * x + m[7] * y + m[8] * z,
  ];
}

// How alike two directions are: 1 is the same way, 0 is sideways, -1 is opposite
export function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

// Hundreds of tiny turns add up to a tiny mistake. This makes it an exact rotation again
export function tidy(m) {
  const toLengthOne = (v) => {
    const length = Math.hypot(...v);
    return [v[0] / length, v[1] / length, v[2] / length];
  };
  const x = toLengthOne([m[0], m[1], m[2]]);
  const lean = dot(x, [m[3], m[4], m[5]]);
  const y = toLengthOne([m[3] - lean * x[0], m[4] - lean * x[1], m[5] - lean * x[2]]);
  return [
    ...x,
    ...y,
    x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0],
  ];
}
