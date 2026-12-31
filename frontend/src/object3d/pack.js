// Opens the .bin files in public/shots. One file holds many pictures, so the browser asks for 1 file and not 64.
// It starts with how many there are and the size of each one, and then come the pictures.
// They stay small (webp) until somebody needs one

const FOLDER = `${import.meta.env.BASE_URL}shots/`;

export async function openPack(fileName) {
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

  const getPicture = (n) => new Blob([new Uint8Array(file, starts[n], sizes[n])], { type: "image/webp" });
  return { count, getPicture };
}
