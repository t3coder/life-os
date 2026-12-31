// Talks to the AI chat of the backend (backend/assistant.py and backend/voice.py)

import { askBackend } from "./account.js";
import { API } from "./api.js";
import { reload } from "./useLog.js";

// Where each kind of thing lives in the backend. The names on the left come from ASSISTANT_ACTIONS in main.py
const URLS = {
  meal: `${API}/meals`,
  sleep: `${API}/sleep`,
  gym_set: `${API}/workout-sets`,
  sport: `${API}/football`, // the sessions of every sport
  assignment: `${API}/assignments`,
  todo: `${API}/todos`,
  task: `${API}/tasks`,
  fun: `${API}/fun`,
  subject: `${API}/subjects`,
  study: `${API}/study-sessions`,
  timer: `${API}/study-sessions`,
};

// Sends a message with the last 6 before it. isSpoken is true if you said it, because then a word can be wrong.
// Gives back { reply, added }, or { error } if it didn't work
export async function askAssistant(message, messages, isSpoken) {
  const history = messages.slice(-6).map(({ role, text }) => ({ role, text: text.slice(0, 1000) }));
  try {
    const res = await askBackend("/assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, history, voice: isSpoken }),
    });
    const answer = await res.json();
    if (!res.ok) return { error: typeof answer.detail === "string" ? answer.detail : "Could not send that." };

    // Load the lists that changed, so every page shows the new things straight away
    const changed = new Set([...answer.added.map((item) => item.type), ...(answer.changed ?? [])].map((type) => URLS[type]));
    if (answer.added.some((item) => item.type === "study" || item.type === "timer")) changed.add(`${API}/subjects`); // the same for a subject
    if (answer.added.some((item) => item.type === "sport")) changed.add(`${API}/sports`); // it can be a new sport
    await Promise.all([...changed].map(reload));
    return answer;
  } catch {
    return { error: "Could not reach the assistant. Is the backend running?" };
  }
}

// Sends a recording. Gives back { text }, what you said ("" if it wasn't clear), or { error } if it didn't work
export async function writeDown(sound) {
  try {
    const res = await askBackend("/transcribe", { method: "POST", body: sound }); // the browser adds what kind it is
    const answer = await res.json();
    if (res.ok) return answer;
    return { error: typeof answer.detail === "string" ? answer.detail : "Could not send that recording." };
  } catch {
    return { error: "Could not reach the assistant. Is the backend running?" };
  }
}

// Removes something that the chat added. Gives back true if it is gone
export async function undoItem({ type, id }) {
  try {
    const res = await askBackend(`${URLS[type].slice(API.length)}/${id}`, { method: "DELETE" });
    await reload(URLS[type]);
    return res.ok || res.status === 404; // 404: already gone
  } catch {
    return false;
  }
}
