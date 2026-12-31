// The app lock: if you have a PIN and nobody touches the page for a while, it locks itself.
// If the page was closed, the backend does the same (find_login in accounts.py)

import { useEffect } from "react";
import { lockNow, useAbout } from "./account.js";

// All tabs share the time of the last touch. Otherwise a forgotten tab would lock the one you are using
const TOUCHED = "last-touch";
const readTouch = () => Number(localStorage.getItem(TOUCHED)) || 0;

export function useAutoLock() {
  const about = useAbout();
  const minutes = about?.has_pin ? about.lock_minutes : null;

  useEffect(() => {
    if (!minutes) return;
    let last = 0;
    function handleTouch() {
      const now = Date.now();
      if (now - last < 5000) return; // often enough
      last = now;
      localStorage.setItem(TOUCHED, now);
    }
    function check() {
      if (Date.now() - readTouch() > minutes * 60_000) lockNow();
    }
    const signs = ["pointerdown", "pointermove", "keydown", "wheel", "touchmove"];
    handleTouch();
    signs.forEach((sign) => window.addEventListener(sign, handleTouch, { passive: true, capture: true }));
    document.addEventListener("visibilitychange", check); // the laptop was asleep, or you come back to this tab
    const timer = setInterval(check, 10_000);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      signs.forEach((sign) => window.removeEventListener(sign, handleTouch, { capture: true }));
    };
  }, [minutes]);
}
