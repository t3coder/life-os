import { API } from "./api.js";
import { reload, useLog } from "./useLog.js";

// Your weight and height, like { weight_kg: 65, height_cm: null }. Sports and Settings both use this.
// This is one object and not a list. Until it has loaded, it is empty
export function useBody() {
  const { items, error, send } = useLog(`${API}/settings`);

  async function saveBody(changes) {
    const saved = await send("PATCH", "", changes);
    if (saved && "weight_kg" in changes) reload(`${API}/football`); // the calories of every session change too
  }

  return { body: Array.isArray(items) ? {} : items, error, saveBody };
}
