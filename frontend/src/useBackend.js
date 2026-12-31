import { useEffect, useState } from "react";
import { API } from "./api.js";

// Does the backend answer? The login page asks that first, so you don't fill in a form for nothing.
// As long as nobody answers, this asks again every few seconds
export function useBackend() {
  const [isThere, setIsThere] = useState(true);

  useEffect(() => {
    let timer;
    let isGone = false; // true once the login page has closed

    async function ask() {
      let answers = false;
      try {
        const res = await fetch(`${API}/health`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
        answers = res.ok;
      } catch {
        // Nobody is there, or it took longer than 6 seconds
      }
      if (isGone) return;
      setIsThere(answers);
      if (!answers) timer = setTimeout(ask, 3000);
    }

    ask();
    return () => {
      isGone = true;
      clearTimeout(timer);
    };
  }, []);

  return isThere;
}
