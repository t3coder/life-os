// The time of a running focus timer, like "25:09".
// Only these small pieces are drawn again every second, and not the whole page

import { useEffect, useState } from "react";
import { formatTimer } from "./dates.js";

// startedAt comes from getStudyWords in summary.js. Without it there is no timer, and this gives back null
function useTimer(startedAt) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  return startedAt ? formatTimer(Math.max(0, Math.floor((now - new Date(startedAt)) / 1000))) : null;
}

// The few words on the labels and boxes of the home page
export function ShortWords({ words }) {
  const time = useTimer(words.startedAt);
  return time ? `Focusing: ${time}` : words.short;
}

// The big number of a part
export function BigNumber({ words }) {
  return useTimer(words.startedAt) ?? words.big;
}

// The same, as large as fits on the front page
export function BigTitle({ words }) {
  const big = useTimer(words.startedAt) ?? words.big;
  const hasTail = /[gpqy/]/.test(big); // letters that hang below the line need more room
  return (
    <h2 className={hasTail ? "words-big has-tail" : "words-big"} style={{ "--letters": big.length }}>
      {big}
    </h2>
  );
}
