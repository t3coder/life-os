// Loads a list from the backend, and can add to it, change it or remove from it.
//
// Every list is kept once, in "lists" below, and shared by the whole app. So when you log a meal
// on the Food page, the number on the home page changes too

import { useEffect, useState, useSyncExternalStore } from "react";
import { showToast } from "./toast.js";

const lists = new Map(); // from a url to its list

function getList(url) {
  if (!lists.has(url)) {
    lists.set(url, {
      data: { items: [], loading: true, failed: false },
      listeners: new Set(), // the components that show this list
      started: false,
      requests: 0,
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

// GET: load the list again and show it everywhere
export async function reload(url) {
  const list = getList(url);
  const number = ++list.requests;
  let changes;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error("Request failed");
    changes = { items: await res.json(), loading: false, failed: false };
  } catch {
    changes = { loading: false, failed: true };
  }
  // After two quick clicks, the first answer can arrive last. It is old by then, so ignore it
  if (number === list.requests) changeList(list, changes);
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
  const { items, loading, failed } = useSyncExternalStore(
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
      const res = await fetch(url + path, {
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
