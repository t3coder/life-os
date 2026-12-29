// The small message at the bottom, like "Removed Paneer wrap" with an Undo button.
// Any file can call showToast. Toast.jsx shows it

let toast = null;
let timer;
const listeners = new Set();

function change(newToast) {
  toast = newToast;
  listeners.forEach((listener) => listener());
}

// undo is the function that puts everything back
export function showToast(text, undo) {
  clearTimeout(timer);
  timer = setTimeout(hideToast, 7000);
  change({ text, undo });
}

export function hideToast() {
  clearTimeout(timer);
  change(null);
}

export const getToast = () => toast;

export function listenToToast(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
