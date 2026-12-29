import { useEffect, useState } from "react";
import { getPreference, setPreference, usePreference } from "./preferences.js";

// The rest between two sets. It counts down, and then you hear three beeps and get a notification.
// Your rest time and the sound are in Settings too (preferences.js)

const canNotify = "Notification" in window;

// Makes a small sound file with three beeps. A sound is a long list of numbers: 8000 for each second,
// from 0 to 255, and 128 is silence. A WAV file starts with 44 bytes that explain this
function makeBeeps() {
  const rate = 8000;
  const sound = new Uint8Array(44 + rate * 0.7).fill(128);
  for (let i = 0; i < rate * 0.7; i++) {
    const time = i / rate;
    const volume = Math.max(0, 1 - (time % 0.25) / 0.18); // every quarter second a beep that fades out
    sound[44 + i] = 128 + Math.sin(time * 880 * 2 * Math.PI) * volume * 110;
  }

  const start = new DataView(sound.buffer);
  const write = (place, text) => [...text].forEach((letter, i) => { sound[place + i] = letter.charCodeAt(0); });
  write(0, "RIFF");
  start.setUint32(4, sound.length - 8, true);
  write(8, "WAVEfmt ");
  start.setUint32(16, 16, true);
  start.setUint16(20, 1, true); // plain sound, not compressed
  start.setUint16(22, 1, true); // one speaker
  start.setUint32(24, rate, true);
  start.setUint32(28, rate, true);
  start.setUint16(32, 1, true);
  start.setUint16(34, 8, true); // 8 bits for each number
  write(36, "data");
  start.setUint32(40, sound.length - 44, true);
  return URL.createObjectURL(new Blob([sound], { type: "audio/wav" }));
}

let beeps = null; // made once, the first time you rest
function beep() {
  if (!getPreference("sound")) return;
  beeps ??= new Audio(makeBeeps());
  beeps.currentTime = 0;
  beeps.play().catch(() => {}); // right after a refresh the browser blocks sound until you click something
}

function notify(text) {
  if (!canNotify || Notification.permission !== "granted") return;
  try {
    const message = new Notification("Rest is over", { body: text, silent: !getPreference("sound") });
    message.onclick = () => window.focus();
  } catch {
    // some phone browsers don't allow this kind of notification. The beeps still work
  }
}

export function useRestTimer() {
  const length = usePreference("restSeconds");
  const [rest, setRest] = useState(null); // { end, text } while you rest, and null when you don't
  const [isOver, setIsOver] = useState(false); // true from the beeps until the next set
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!rest) return;
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time < rest.end) return;
      beep();
      notify(rest.text);
      setRest(null);
      setIsOver(true);
    }, 250);
    return () => clearInterval(timer);
  }, [rest]);

  return {
    length,
    isOver,
    secondsLeft: rest ? Math.max(0, Math.ceil((rest.end - now) / 1000)) : null,

    // Call this on a click, because the browser only asks for permission after one
    askPermission() {
      if (canNotify && Notification.permission === "default") Notification.requestPermission();
    },
    // text is what the notification says
    start(text) {
      setNow(Date.now());
      setRest({ end: Date.now() + length * 1000, text });
      setIsOver(false);
    },
    stop() {
      setRest(null);
      setIsOver(false);
    },
    // Makes the rest longer or shorter, also the one that is running now
    change(seconds) {
      const newLength = Math.min(600, Math.max(15, length + seconds));
      setPreference("restSeconds", newLength);
      if (rest) setRest({ ...rest, end: rest.end + (newLength - length) * 1000 });
    },
  };
}
