import { API } from "./api.js";

const answers = new Map(); // from a text to its answer, so the same text is only looked up once

// Asks the backend for the calories and protein of a text like "100g rice".
// Gives back { calories, protein_g, items }, or { error } if it didn't work
export function lookUpFood(text) {
  if (!answers.has(text)) {
    const answer = ask(text);
    answers.set(text, answer);
    answer.then(({ error }) => {
      if (error) answers.delete(text); // so you can try it again
    });
  }
  return answers.get(text);
}

async function ask(text) {
  try {
    const res = await fetch(`${API}/food-lookup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const answer = await res.json();
    if (res.ok) return answer;
    return { error: typeof answer.detail === "string" ? answer.detail : "Could not look that up." };
  } catch {
    return { error: "Could not look up the calories. Is the backend running?" };
  }
}
