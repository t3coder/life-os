// Reads the replies of the AI chat aloud: with a natural voice of Groq, or with a voice of this browser

import { askBackend } from "./account.js";
import { getPreference } from "./preferences.js";
import { forSpeaking, joinSounds, rankVoices, splitText } from "./speechText.js";
import { showToast } from "./toast.js";

// The voices of Groq: the name that the backend wants, and the name that you see
export const NATURAL = [["hannah", "Hannah"], ["diana", "Diana"], ["autumn", "Autumn"]];

const MOST_LINES = 20; // this many lines stay in memory, so the same one isn't requested twice

const browserVoice = window.speechSynthesis; // some browsers don't have it
const lines = new Map(); // from "hannah Added it." to the address of its sound
let turn = 0; // goes up with every new line and every stop. So an old one knows that it is too late
let player = null; // the sound that plays now

// The browser loads its voices a bit later than the page, so wait for them, but not longer than a second
export function loadVoices() {
  const voices = browserVoice?.getVoices() ?? [];
  if (!browserVoice || voices.length > 0) return Promise.resolve(voices);
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      browserVoice.removeEventListener("voiceschanged", finish);
      resolve(browserVoice.getVoices());
    };
    const timer = setTimeout(finish, 1000);
    browserVoice.addEventListener("voiceschanged", finish);
  });
}

// Who reads until you choose: Clara if this browser has her, or else Hannah
export function bestSpeaker(voices) {
  const [first] = rankVoices(voices);
  return first && /\bclara\b/i.test(first.name) ? `device:${first.name}` : "groq:hannah";
}

export function stopSpeaking() {
  turn += 1;
  browserVoice?.cancel();
  player?.pause();
  player = null;
}

// Reads a short version of the text
export async function speak(text) {
  stopSpeaking();
  const mine = turn;
  const words = forSpeaking(text);
  if (!words) return;

  const voices = await loadVoices();
  if (mine !== turn) return; // you stopped it in the meantime
  const speaker = getPreference("speaker") || bestSpeaker(voices);
  if (!speaker.startsWith("groq:")) {
    speakInBrowser(words, voices, speaker.replace("device:", ""));
    return;
  }

  try {
    const sound = await getSound(words, speaker.replace("groq:", ""));
    if (mine === turn) await play(sound);
  } catch (problem) {
    if (mine !== turn) return;
    showToast(`${problem.message}. Using the voice of your browser.`);
    speakInBrowser(words, voices, "");
  }
}

// name is the voice you chose. If it isn't there, the best one is used
function speakInBrowser(words, voices, name) {
  if (!browserVoice) return;
  const speech = new SpeechSynthesisUtterance(words);
  speech.voice = voices.find((voice) => voice.name === name)
    ?? rankVoices(voices)[0] ?? voices.find(({ lang }) => lang.startsWith("en")) ?? null;
  speech.lang = speech.voice?.lang ?? "en";
  speech.rate = getPreference("voiceSpeed");
  browserVoice.speak(speech);
}

// Gives back the address of the sound. It comes from memory if this line was read before
function getSound(words, speaker) {
  const key = `${speaker} ${words}`;
  const known = lines.get(key);
  if (known) return known;

  const sound = makeSound(words, speaker);
  lines.set(key, sound);
  sound.catch(() => lines.delete(key)); // so it can be tried again
  if (lines.size > MOST_LINES) {
    const [oldest, old] = lines.entries().next().value;
    lines.delete(oldest);
    old.then(URL.revokeObjectURL, () => {});
  }
  return sound;
}

// All the pieces are requested together and become one sound, so there is no gap between them
async function makeSound(words, speaker) {
  const pieces = await Promise.all(splitText(words).map((piece) => askGroq(piece, speaker)));
  return URL.createObjectURL(new Blob([joinSounds(pieces)], { type: "audio/wav" }));
}

async function askGroq(text, voice) {
  let res;
  try {
    res = await askBackend("/speak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice }),
    });
  } catch {
    throw new Error("Could not reach the natural voice");
  }
  if (res.ok) return res.arrayBuffer();
  const answer = await res.json().catch(() => ({}));
  throw new Error(typeof answer.detail === "string" ? answer.detail : "The natural voice isn't working right now");
}

// Finishes when the sound has ended or was stopped
function play(address) {
  return new Promise((resolve, reject) => {
    player = new Audio(address);
    player.playbackRate = getPreference("voiceSpeed");
    player.onended = resolve;
    player.onpause = resolve;
    player.onerror = () => reject(new Error("The natural voice could not be played"));
    player.play().catch((problem) => (
      problem.name === "AbortError" ? resolve() : reject(new Error("The browser blocked the sound"))
    ));
  });
}
