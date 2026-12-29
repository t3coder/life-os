// Gets a reply ready to be read aloud, and picks a voice. There is no browser code here, so the tests can use it

const MOST_LETTERS = 200; // Groq doesn't take more at once (backend/speaker.py)
const MOST_SENTENCES = 2; // you can read the rest

// Short words that sound strange, and what to say instead
const WORDS = [
  [/(\d)\s*kcal\b/gi, "$1 calories"],
  [/(\d)\s*cals?\b/gi, "$1 calories"],
  [/(\d)\s*kgs?\b/gi, "$1 kilos"],
  [/(\d)\s*g\b/gi, "$1 grams"],
  [/(\d)\s*ml\b/gi, "$1 milliliters"],
  [/(\d)\s*(?:min|mins)\b/gi, "$1 minutes"],
  [/(\d)\s*h\b/gi, "$1 hours"],
  [/(\d)\s*m\b/gi, "$1 minutes"], // "20h 5m" is about time everywhere in the app
  [/(\d)\s*[x×]\s*(?=\d)/gi, "$1 times "],
  [/\be\.g\.\s*/gi, "for example "],
  [/&/g, " and "],
  [/%/g, " percent"],
];

// "Added 100g rice, 129 cal." to "Added 100 grams rice, 129 calories."
export function forSpeaking(text) {
  let words = text.replace(/https?:\/\/\S+/g, "");
  for (const [short, long] of WORDS) words = words.replace(short, long);
  words = words
    .replace(/\b1 (gram|calorie|minute|hour|kilo)s\b/g, "1 $1")
    .replace(/\p{Extended_Pictographic}|\uFE0F/gu, "")
    .replace(/[*_#`~|<>[\]{}]/g, "") // Groq would read [cheerful] as an order
    .replace(/(\d),(?=\d{3}\b)/g, "$1") // 1,235 is one number
    .replace(/[();]|:(?!\d)/g, ", ") // but 21:30 stays
    .replace(/[\s,]*,(?=\s*[,.!?])/g, "")
    .replace(/\s+(?=[,.!?])/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return splitSentences(words).slice(0, MOST_SENTENCES).join(" ");
}

// A dot only ends a sentence if a space comes after it, so 2.7 stays together
const splitSentences = (text) => text.split(/(?<=[.!?])\s+/).filter(Boolean);

// Pieces that are short enough for Groq. It cuts after a sentence, or else after a word
export function splitText(text) {
  const pieces = [];
  let piece = "";
  const parts = splitSentences(text).flatMap((sentence) => (sentence.length > MOST_LETTERS ? sentence.split(" ") : sentence));
  for (const part of parts) {
    if (piece && piece.length + 1 + part.length > MOST_LETTERS) {
      pieces.push(piece);
      piece = "";
    }
    piece = piece ? `${piece} ${part}` : part.slice(0, MOST_LETTERS);
  }
  return piece ? [...pieces, piece] : pieces;
}

// Finds the real sound in a wav file. Before it are the format and how long it is
function readWav(file) {
  const view = new DataView(file);
  const bytes = new Uint8Array(file);
  let format = null;
  for (let at = 12; at + 8 <= bytes.length;) {
    const name = String.fromCharCode(...bytes.slice(at, at + 4));
    const size = view.getUint32(at + 4, true);
    const start = at + 8;
    if (name === "fmt ") format = bytes.slice(start, start + 16);
    // The size can be too big, if the length wasn't known yet when the file started
    if (name === "data" && format) return { format, sound: bytes.slice(start, start + size) };
    at = start + size + (size % 2);
  }
  throw new Error("The natural voice sent a strange sound");
}

// Makes one wav file of all the pieces
export function joinSounds(files) {
  const pieces = files.map(readWav);
  const length = pieces.reduce((total, { sound }) => total + sound.length, 0);
  const result = new Uint8Array(44 + length);
  const view = new DataView(result.buffer);
  const write = (at, name) => result.set(new TextEncoder().encode(name), at);
  write(0, "RIFF");
  view.setUint32(4, 36 + length, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  result.set(pieces[0].format, 20);
  write(36, "data");
  view.setUint32(40, length, true);
  let at = 44;
  for (const { sound } of pieces) {
    result.set(sound, at);
    at += sound.length;
  }
  return result.buffer;
}

// The browser doesn't say which voices are female, so these are the names of the ones I know.
// Clara and Linda are Canadian
const FEMALE = /\b(clara|linda|aria|jenny|michelle|ava|emma|ana|sonia|libby|maisie|natasha|neerja|heera|zira|hazel|susan|catherine|samantha|karen|moira|tessa|female)\b/i;

// The English female voices of this device, with the best one first
export function rankVoices(voices) {
  const points = ({ name, lang }) =>
    (/\bclara\b/i.test(name) ? 4 : 0) + (/^en[-_]CA/i.test(lang) ? 2 : 0) + (/natural/i.test(name) ? 1 : 0);
  return voices
    .filter(({ name, lang }) => /^en\b/i.test(lang.replace("_", "-")) && FEMALE.test(name))
    .sort((a, b) => points(b) - points(a) || a.name.localeCompare(b.name));
}

// "Microsoft Clara Online (Natural) - English (Canada)" to "Clara, Canada"
export function voiceLabel({ name, lang }) {
  const [person] = name.replace(/^(Microsoft|Google|Apple)\s+/i, "").split(/ Online| - |\s\(/);
  const country = lang.replace("_", "-").split("-")[1];
  const place = country && new Intl.DisplayNames("en", { type: "region" }).of(country.toUpperCase());
  return place ? `${person}, ${place}` : person;
}
