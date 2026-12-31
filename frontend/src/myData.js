// Export, import and reset of all your data (backend/backup.py does the work).
// Every function gives back { error } if it didn't work

import { askBackend } from "./account.js";
import { getDay } from "./dates.js";
import { isLockedFile, lockFile, openFile } from "./fileLock.js";
import { exportPreferences, forgetWorkout, replacePreferences } from "./preferences.js";

const NOT_A_BACKUP = "This is not a Tracko backup. Nothing changed.";
const OFFLINE = "Could not reach the backend. Is it running? Nothing changed.";

async function ask(path, body) {
  try {
    const res = await askBackend(`/data${path}`, body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const answer = await res.json();
    if (res.ok) return answer;
    return { error: typeof answer.detail === "string" ? `${answer.detail}.` : NOT_A_BACKUP };
  } catch {
    return { error: OFFLINE };
  }
}

// Saves one JSON file on your computer: everything from the database, and your choices in this browser.
// With a password it is locked, and nobody can read it without that
export async function downloadBackup(password) {
  const data = await ask("");
  if (data.error) return { error: "Could not make the backup. Is the backend running?" };
  const content = { ...data, browser: exportPreferences() };
  const file = new Blob([JSON.stringify(password ? await lockFile(content, password) : content, null, 1)], { type: "application/json" });

  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `tracko-backup-${getDay(new Date())}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000); // the browser needs a moment to save it
  return {};
}

// Reads a file from your computer and lets the backend check all of it. Nothing is saved yet.
// Gives back { content, rows, exported_at, has_data }, or { needsPassword } if the file is locked
export async function checkBackup(file, password) {
  let content;
  try {
    content = JSON.parse(await file.text());
  } catch {
    return { error: NOT_A_BACKUP };
  }
  if (isLockedFile(content)) {
    if (!password) return { needsPassword: true };
    content = await openFile(content, password);
    if (!content) return { error: "That is not the password of this file.", needsPassword: true };
  }
  const answer = await ask("/check", { file: content });
  return answer.error ? { error: `${answer.error} Nothing changed.` } : { ...answer, content };
}

export async function importBackup(content) {
  const answer = await ask("/import", { file: content, replace: true });
  if (answer.error) return answer;
  replacePreferences(content.browser);
  startAgain(`Imported ${sayRows(answer.rows)}.`);
  return answer;
}

// part is "everything" or one part. word is what you typed. The backend checks it once more
export async function resetData(word, part, name) {
  const answer = await ask("/reset", { word, part });
  if (answer.error) return answer;
  if (part === "everything") replacePreferences();
  if (part === "gym") forgetWorkout();
  startAgain(`${name} is empty now. Deleted ${sayRows(answer.deleted)}.`);
  return answer;
}

export const sayRows = (n) => (n === 1 ? "1 item" : `${n.toLocaleString("en-IN")} items`);

// ---------- Loading the page again, so nothing old is left on it ----------

const MESSAGE = "my-data-message";

function startAgain(message) {
  sessionStorage.setItem(MESSAGE, message);
  window.location.reload();
}

export const getMessage = () => sessionStorage.getItem(MESSAGE) ?? "";
export const forgetMessage = () => sessionStorage.removeItem(MESSAGE);
