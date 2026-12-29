import { API } from "./api.js";
import { useLog } from "./useLog.js";

// Your daily targets, like { protein_g: 130, sleep_hours: 7.5 }. A target you didn't set is null.
// This is one object and not a list. Until it has loaded, it is empty
export function useTargets() {
  const { items, saving, error, send } = useLog(`${API}/targets`);
  return {
    targets: Array.isArray(items) ? {} : items,
    saving,
    error,
    saveTargets: (changes) => send("PATCH", "", changes),
  };
}
