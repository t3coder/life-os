// Who is logged in, in this browser. The key of the login is in a cookie that no code on a page can read,
// and the browser sends it by itself (backend/accounts.py). Here is only what the page needs to know

import { useSyncExternalStore } from "react";
import { API, NO_BACKEND, isBackendHere } from "./api.js";
import { askConfirm } from "./confirm.js";
import { getDay } from "./dates.js";
import { signWithPasskey } from "./passkey.js";
import { forgetTips, forgetWorkout, setPreference } from "./preferences.js";

const KEY = "account"; // { email, is_demo, has_pin, is_locked }. Nothing secret, only to know which page to open

function readAccount() {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export const account = readAccount(); // null if nobody is logged in. After a change the page loads again

function remember({ email, is_demo, has_pin = false, is_locked = false }) {
  localStorage.setItem(KEY, JSON.stringify({ email, is_demo, has_pin, is_locked }));
}

// Loads the page again, so nothing of the last person is left on it
function startAgain() {
  window.location.replace(window.location.pathname);
}

function leave() {
  localStorage.removeItem(KEY);
  forgetWorkout();
  forgetTips();
  startAgain();
}

// The other tabs of Tracko do the same as this one, when you log out or lock it here
window.addEventListener("storage", (event) => {
  if (event.key !== KEY) return;
  const now = readAccount();
  if (now?.email !== account?.email || now?.is_locked) startAgain();
});

// ---------- Asking the backend ----------

// Use this in place of fetch for everything that goes to the backend. path is like "/meals".
// If the login has ended, you go to the login page. If the app is locked, you get the lock
export async function askBackend(path, options = {}) {
  const res = await fetch(API + path, { ...options, credentials: "same-origin", cache: "no-store" });
  if (res.status === 401 && account) leave();
  if (res.status === 423 && !account?.is_locked) showLock();
  return res;
}

export const sendJson = (path, body, method = "POST", signal = undefined) =>
  askBackend(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });

// For the forms. Gives back the answer, or { error, code } if it didn't work. signal can stop it, after a time
export async function send(path, body = {}, method = "POST", signal = undefined) {
  try {
    const res = await sendJson(path, body, method, signal);
    if (res.status === 204) return {};
    const answer = await res.json();
    if (res.ok) return answer;
    return { error: typeof answer.detail === "string" ? `${answer.detail}.` : "Please check what you typed.", code: answer.code };
  } catch {
    return { error: NO_BACKEND };
  }
}

// For the important things, like a new password. The backend can say "first show that it is you".
// Then that question comes up (Confirm.jsx), and after a good answer this tries once more
export async function sendSure(path, body, method) {
  const answer = await send(path, body, method);
  if (answer.code !== "confirm") return answer;
  return (await askConfirm()) ? send(path, body, method) : { error: "Nothing changed.", isCancelled: true };
}

// ---------- Getting in and out ----------

// How long a login may take. Online the backend can be asleep, and waking up takes about a minute
const LONGEST_LOGIN = isBackendHere ? 20_000 : 90_000; // milliseconds

// Gives back { error }, or { step } if a code has to come first. Otherwise the app opens
async function enter(path, body, shirtName) {
  const answer = await send(path, body, "POST", AbortSignal.timeout(LONGEST_LOGIN));
  if (answer.error || answer.step) return answer;
  forgetTips();
  if (shirtName) setPreference("shirt", { name: shirtName.trim().toUpperCase().slice(0, 12), number: "10" });
  remember(answer);
  startAgain();
  return answer;
}

export const logIn = (email, password) => enter("/log-in", { email, password });
export const sendSecondStep = (code) => enter("/second-step", { code });
export const signUp = (email, password, name) => enter("/sign-up", { email, password }, name);
export const tryDemo = () => enter("/demo", { today: getDay(new Date()) });

// Asks the backend for a question, lets your device sign it, and sends that to path
export async function answerWithPasskey(path, sendIt = send) {
  const options = await send("/passkey/ask");
  if (options.error) return options;
  const signed = await signWithPasskey(options);
  return signed.error ? signed : sendIt(path, signed);
}

export const logInWithPasskey = () => answerWithPasskey("/passkey/log-in", enter);

export async function logOut() {
  await send("/log-out"); // also if this fails, this browser forgets you
  leave();
}

export async function deleteAccount() {
  const answer = await sendSure("/delete-account", { word: "DELETE" });
  if (!answer.error) leave();
  return answer;
}

// ---------- The app lock ----------

// The page loads again and shows the lock (Gate.jsx). So nothing you logged stays in the memory of the page
function showLock() {
  if (account) remember({ ...account, is_locked: true });
  startAgain();
}

export async function lockNow() {
  const answer = await send("/lock");
  if (!answer.error) showLock();
}

export function openAgain() {
  remember({ ...account, is_locked: false });
  startAgain();
}

// ---------- About the account: the two-step login, warnings and more ----------

let about = null; // what /account says. null until it has answered
let asking = null; // so two parts of the page that want it at the same time only ask once
const listeners = new Set();

export function loadAbout() {
  asking ??= askBackend("/account")
    .then((res) => (res.ok ? res.json() : null), () => null)
    .then((answer) => {
      asking = null;
      if (!answer) {
        setTimeout(() => about ?? loadAbout(), 10_000); // the backend is off or asleep, so try again later
        return null;
      }
      about = answer;
      remember(answer);
      listeners.forEach((listener) => listener());
      return answer;
    });
  return asking;
}

function listen(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useAbout = () => useSyncExternalStore(listen, () => about);
