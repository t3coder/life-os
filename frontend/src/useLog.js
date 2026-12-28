// Shared by Football.jsx, Food.jsx and Sleep.jsx, so the same code isn't written 3 times
import { useCallback, useEffect, useState } from "react";

// Today's date like "2026-12-28", which is the format a date box needs
export function getToday() {
  return new Date().toLocaleDateString("en-CA");
}

// Turns "2026-12-28" into a friendlier date like "Mon, 28 Dec 2026"
export function formatDate(date) {
  return new Date(date + "T00:00").toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// A custom hook: it loads a list from the backend, and can add to it or delete from it
export function useLog(url) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // GET: load the list. useCallback keeps this the same function between redraws,
  // so the useEffect below only runs once
  const load = useCallback(() => {
    return fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error("Request failed");
        return res.json();
      })
      .then((data) => {
        setItems(data);
        setError("");
      })
      .catch(() => setError("Could not load the list. Is the backend running?"))
      .finally(() => setLoading(false));
  }, [url]);

  // Load the list once, when the page opens
  useEffect(() => {
    load();
  }, [load]);

  // POST: add one. Gives back true if it worked, so the form knows it can be emptied
  async function addItem(item) {
    setSaving(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item),
      });
      if (!res.ok) throw new Error("Request failed");
      await load();
      return true;
    } catch {
      setError("Could not save that. Please try again.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  // DELETE: remove one
  async function deleteItem(id) {
    try {
      const res = await fetch(`${url}/${id}`, { method: "DELETE" });
      // 404 means it is already gone, so loading the list again is enough
      if (!res.ok && res.status !== 404) throw new Error("Request failed");
      await load();
    } catch {
      setError("Could not delete that. Please try again.");
    }
  }

  return { items, loading, saving, error, addItem, deleteItem };
}
