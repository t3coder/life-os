// Loads a list from the backend, and can add to it, change it or remove from it.
//
// Every list is kept once, in "lists" below, and shared by the whole app. So when you log a meal
// on the Food page, the number on the home page changes too

import { useEffect, useState, useSyncExternalStore } from "react";
import { askBackend } from "./account.js";
import { API } from "./api.js";
import { showToast } from "./toast.js";

// These get very long after a few years. So the page first asks for "/meals/recent", with only the last
// weeks and how many older ones there are (backend/recent.py). "Show more" loads the rest
const LONG_LISTS = ["study-sessions", "workout-sets", "meals", "sleep", "tasks", "todos"].map((name) => `${API}/${name}`);

const getPath = (url) => url.slice(API.length); // "http://.../meals" to "/meals"

const lists = new Map(); // from a url to its list

function getList(url) {
  if (!lists.has(url)) {
    lists.set(url, {
      // older: how many more there are in the database. about: what else the backend says about those
      data: { items: [], older: 0, about: {}, loading: true, failed: false },
      listeners: new Set(), // the components that show this list
      started: false,
      wantsAll: false, // true after "Show more"
      busy: null, // the request that is on its way
      next: null, // the one after that
    });
  }
  return lists.get(url);
}

// Calls "listener" when the list changes. Gives back a function that stops it
function listenTo(url, listener) {
  const { listeners } = getList(url);
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function changeList(list, changes) {
  list.data = { ...list.data, ...changes }; // a new object, so React sees that it changed
  list.listeners.forEach((listener) => listener());
}

// GET: load the list again and show it everywhere.
// The same list is never loaded twice at once. If it is on its way already, that answer can be too old,
// so it loads once more after that. However often you ask in the meantime, that is only one time
export function reload(url) {
  const list = getList(url);
  if (list.busy) {
    list.next ??= list.busy.then(() => {
      list.next = null;
      return reload(url);
    });
    return list.next;
  }
  list.busy = load(url, list).finally(() => (list.busy = null));
  return list.busy;
}

async function load(url, list) {
  const isShort = LONG_LISTS.includes(url) && !list.wantsAll;
  try {
    const res = await askBackend(getPath(isShort ? `${url}/recent` : url));
    if (!res.ok) throw new Error("Request failed");
    const answer = await res.json();
    const { items, older, ...about } = isShort ? answer : { items: answer, older: 0 };
    changeList(list, { items, older, about, loading: false, failed: false });
  } catch {
    changeList(list, { loading: false, failed: true });
  }
}

// For "Show more" and "Show less". true loads the older ones too, and false leaves them out again the next time
async function showAll(url, isAll = true) {
  const list = getList(url);
  list.wantsAll = isAll;
  if (isAll && list.data.older > 0) await reload(url);
}

// Many components can show the same list, but only the first one has to load it
function loadOnce(url) {
  const list = getList(url);
  if (list.started) return;
  list.started = true;
  reload(url);
}

// Load everything again, for example after you started the backend
export function reloadAll() {
  return Promise.all([...lists.keys()].map(reload));
}

export function useLog(url) {
  const list = getList(url);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  // React's own hook for data that lives outside a component.
  // The first function says how to listen for changes, the second gives the data
  const { items, older, about, loading, failed } = useSyncExternalStore(
    (listener) => listenTo(url, listener),
    () => list.data
  );

  // Load the list when the component appears on the page
  useEffect(() => loadOnce(url), [url]);

  // Send a change to the backend, then load the fresh list.
  // Gives back the backend's answer if it worked, and false if it didn't.
  // That way a form knows if it can be emptied
  async function send(method, path, body) {
    setSaving(true);
    setSaveError("");
    try {
      const res = await askBackend(getPath(url + path), {
        method: method,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      await reload(url);
      if (method === "DELETE" && (res.ok || res.status === 404)) return true; // 404: already gone
      const answer = await res.json();
      if (res.ok) return answer;

      // The backend explains what went wrong, for example "DBMS is already in your subjects"
      const { detail } = answer;
      setSaveError(typeof detail === "string" ? detail : "Please check what you typed.");
      return false;
    } catch {
      setSaveError("Could not save that. Is the backend running?");
      return false;
    } finally {
      setSaving(false);
    }
  }

  // Remove one, and offer to put it back. The backend gives it a new id, but nothing else changes
  async function removeItem(item, name) {
    const removed = await send("DELETE", `/${item.id}`);
    if (removed) showToast(`Removed ${name}`, () => send("POST", "", item));
  }

  return {
    items,
    older,
    about,
    showAll: (isAll) => showAll(url, isAll),
    loading,
    saving,
    error: saveError || (failed ? "Could not load this list. Is the backend running?" : ""),
    send,
    addItem: (item) => send("POST", "", item),
    updateItem: (id, changes) => send("PATCH", `/${id}`, changes),
    removeItem,
  };
}

// "loading" until every one of these lists is here, "offline" if one of them can't be loaded
export function useStatus(urls) {
  return useSyncExternalStore(
    (listener) => {
      const stops = urls.map((url) => listenTo(url, listener));
      return () => stops.forEach((stop) => stop());
    },
    () => {
      const all = urls.map((url) => getList(url).data);
      if (all.some((data) => data.failed)) return "offline";
      return all.some((data) => data.loading) ? "loading" : "ready";
    }
  );
}
