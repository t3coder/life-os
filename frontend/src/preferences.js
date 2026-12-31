// Your choices that are saved in this browser: the look, the timers, the voice and the shirt.
// There is one copy of each, here. So when you change one in Settings, the chat and the gym know it too.
// Your weight, height and targets are not here, because those are in the database

import { useSyncExternalStore } from "react";

// key: its name in the browser. start: what it is until you choose something else
const PREFERENCES = {
  look: { key: "look", start: "dark", options: ["dark", "light", "device"] }, // public/look.js reads these two
  lessMotion: { key: "less-motion", start: false },
  hideScreen: { key: "hide-screen", start: false }, // cover the page while you are in another app
  character: { key: "character", start: "person", options: ["person", "woman"] }, // who stands on the home page
  shirt: { key: "shirt", start: { name: "TRACKO", number: "10" } },
  focusMinutes: { key: "focus-minutes", start: null, min: 1, max: 600 }, // null means no plan
  restSeconds: { key: "rest-seconds", start: 90, min: 15, max: 600 },
  sound: { key: "sound", start: true },
  readAloud: { key: "chat-aloud", start: true },
  speaker: { key: "chat-voice", start: "" }, // who reads the replies. "" is the best one there is (speech.js)
  voiceSpeed: { key: "voice-speed", start: 1, min: 0.5, max: 2 },
  microphone: { key: "chat-mic", start: "" }, // "" is the normal one of your computer or phone
  silence: { key: "voice-silence", start: 1.5, min: 1, max: 5 }, // seconds
};
const WORKOUT = "workout"; // the workout you are doing now (Workout.jsx)

const values = new Map(); // what was read already. The same object comes back, and React needs that
const listeners = new Set();

// The browser only saves text. This turns it back, and a strange text gives the start value
function parse(text, { start, options, min, max }) {
  if (text === null) return start;
  if (typeof start === "boolean") return text === "off" ? false : text === "on" ? true : start;
  if (min !== undefined) {
    const number = Number(text);
    return text !== "" && number >= min && number <= max ? number : start;
  }
  if (typeof start === "object") {
    try {
      const { name, number } = JSON.parse(text);
      return {
        name: typeof name === "string" ? name.slice(0, 12) : start.name,
        number: typeof number === "string" ? number.slice(0, 2) : start.number,
      };
    } catch {
      return start;
    }
  }
  return options && !options.includes(text) ? start : text;
}

function write(value) {
  if (typeof value === "boolean") return value ? "on" : "off";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

export function getPreference(name) {
  if (!values.has(name)) {
    let text = null;
    try {
      text = localStorage.getItem(PREFERENCES[name].key);
    } catch {
      // Private windows can refuse. Then you get the start values
    }
    values.set(name, parse(text, PREFERENCES[name]));
  }
  return values.get(name);
}

// null means: back to the start value
export function setPreference(name, value) {
  const { key, start } = PREFERENCES[name];
  values.set(name, value ?? start);
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, write(value));
  } catch {
    // It still changes until you close the page
  }
  if (name === "look" || name === "lessMotion") window.applyLook();
  listeners.forEach((listener) => listener());
}

function listen(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// For components: const sound = usePreference("sound")
export const usePreference = (name) => useSyncExternalStore(listen, () => getPreference(name));

// ---------- For the backup (myData.js). After these two the page loads again ----------

export function exportPreferences() {
  const result = {};
  for (const { key } of Object.values(PREFERENCES)) {
    const text = localStorage.getItem(key);
    if (text !== null) result[key] = text;
  }
  return result;
}

// saved is what exportPreferences gave. Without it, everything goes back to the start.
// Strange values do no harm, because parse() ignores them
export function replacePreferences(saved = {}) {
  localStorage.removeItem(WORKOUT);
  for (const { key } of Object.values(PREFERENCES)) {
    if (typeof saved?.[key] === "string") localStorage.setItem(key, saved[key]);
    else localStorage.removeItem(key);
  }
}

export const forgetWorkout = () => localStorage.removeItem(WORKOUT);
export const forgetTips = () => localStorage.removeItem("tips"); // the tips of pAI (TipCard.jsx)
