// "Show that it is you": the question before something important changes. Any file can call askConfirm.
// Confirm.jsx shows the question

let answer = null; // while the question is open: the function that takes the answer
const listeners = new Set();

function change(next) {
  answer = next;
  listeners.forEach((listener) => listener());
}

// Gives back true if you showed who you are, and false if you closed the question
export const askConfirm = () => new Promise((resolve) => change(resolve));

export function closeConfirm(isRight) {
  answer?.(isRight);
  change(null);
}

export const isAsking = () => answer !== null;

export function listenToConfirm(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
