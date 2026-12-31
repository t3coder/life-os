// Locks a backup with a password, so nobody else can read the file. It happens here in the browser,
// and the password goes nowhere. If you forget it, nobody can open the file any more
//
// PBKDF2 turns the password into a key, slowly on purpose. AES-GCM locks the text with it, and also
// notices if somebody changed the file

const ROUNDS = 600_000;
const toText = (bytes) => btoa(Array.from(new Uint8Array(bytes), (byte) => String.fromCharCode(byte)).join(""));
const toBytes = (text) => Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));

async function makeKey(password, salt, rounds) {
  const start = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, start, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]
  );
}

export async function lockFile(content, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12)); // so the same file never looks the same twice
  const key = await makeKey(password, salt, ROUNDS);
  const locked = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(JSON.stringify(content)));
  return { app: "Tracko", locked: true, rounds: ROUNDS, salt: toText(salt), iv: toText(iv), content: toText(locked) };
}

export const isLockedFile = (file) => file?.locked === true && typeof file.content === "string";

// Gives back the content, or null if the password isn't right
export async function openFile(file, password) {
  try {
    const rounds = Math.min(Number(file.rounds), 5_000_000); // a strange file must not keep the browser busy for ever
    const key = await makeKey(password, toBytes(file.salt), rounds);
    const open = await crypto.subtle.decrypt({ name: "AES-GCM", iv: toBytes(file.iv) }, key, toBytes(file.content));
    return JSON.parse(new TextDecoder().decode(open));
  } catch {
    return null;
  }
}
