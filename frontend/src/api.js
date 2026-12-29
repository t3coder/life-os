// Where the backend is. When the app goes online, set VITE_API_URL and nothing else has to change
export const API = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:8001";
