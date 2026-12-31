// Where the backend is: on the same website, under /api. On your own computer vite.config.js sends that on
// to the backend, and online vercel.json does
export const API = "/api";

// Is the backend on this computer? Online it can be asleep, and then you only have to wait
export const isBackendHere = ["localhost", "127.0.0.1"].includes(window.location.hostname);

// What to do if it doesn't answer
export const NO_BACKEND = isBackendHere
  ? "The backend doesn't answer. Close the black windows and open start.bat again."
  : "Tracko is waking up. That can take a minute.";
