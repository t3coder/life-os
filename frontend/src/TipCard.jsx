import { useState } from "react";
import { askBackend } from "./account.js";
import { getDay } from "./dates.js";
import PaiName from "./PaiName.jsx";

const KEY = "tips"; // { day, study: "...", food: "..." }. The tips of an older day are thrown away

function readTips() {
  try {
    const tips = JSON.parse(localStorage.getItem(KEY));
    return tips?.day === getDay(new Date()) ? tips : {};
  } catch {
    return {};
  }
}

// One tip from pAI at the top of a page. It only asks when you click, because the free plan
// of Groq has a limit for each day. The tip stays until tomorrow, or until you want a new one
function TipCard({ part }) {
  const [tip, setTip] = useState(() => readTips()[part] ?? null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState(""); // nothing is wrong, you only have to wait. So this one isn't red

  async function handleClick() {
    setIsBusy(true);
    setError("");
    setNote("");
    try {
      const res = await askBackend("/tip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ part }),
      });
      const answer = await res.json();
      if (res.ok) {
        setTip(answer.tip);
        localStorage.setItem(KEY, JSON.stringify({ ...readTips(), day: getDay(new Date()), [part]: answer.tip }));
      } else if (res.status === 503) setNote(`${answer.detail}.`);
      else setError(typeof answer.detail === "string" ? answer.detail : "Could not get a tip.");
    } catch {
      setError("Could not get a tip. Is the backend running?");
    }
    setIsBusy(false);
  }

  return (
    <section className="card full tip" aria-label="Tip from pAI">
      <PaiName />
      <p className={error ? "error" : tip && !note ? undefined : "dim"} aria-live="polite">
        {isBusy ? "Looking at your day..." : error || note || tip || "Want a tip for this page?"}
      </p>
      <button type="button" className="quiet-button" disabled={isBusy} onClick={handleClick}>
        {tip ? "New tip" : "Get a tip"}
      </button>
    </section>
  );
}

export default TipCard;
