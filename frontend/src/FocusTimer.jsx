import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { API } from "./api.js";
import { formatMinutes, formatTimer } from "./dates.js";
import { getPart } from "./parts.js";
import { getPreference, usePreference } from "./preferences.js";
import { useLog } from "./useLog.js";
import "./FocusTimer.css";

// The playful messages. Add your own here!
const NUDGES = [
  "Psst... your notes miss you already.",
  "That other tab won't be on the exam.",
  "Plot twist: you go back and finish this.",
  "Your timer is still running. Are you?",
  "Future you says thanks for coming back!",
  "The internet will still be here later. Promise.",
];

function randomNudge() {
  return NUDGES[Math.floor(Math.random() * NUDGES.length)];
}

// Not every browser has these features, so check first
const canNotify = "Notification" in window;
const canOpenMiniWindow = "documentPictureInPicture" in window;

// Shows one random nudge, if you allowed notifications
function showNudge() {
  if (!canNotify || Notification.permission !== "granted") return null;

  try {
    const nudge = new Notification("Back to focusing?", { body: randomNudge(), silent: !getPreference("sound") });
    nudge.onclick = () => window.focus(); // clicking it brings you back to this tab
    return nudge;
  } catch {
    return null; // some phone browsers don't allow this kind of notification
  }
}

function FocusTimer({ subjects }) {
  // All study sessions from the backend, newest first
  const { items: sessions, loading, saving, error, send } = useLog(`${API}/study-sessions`);

  // What is chosen and typed in the form
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState("");
  const normalMinutes = usePreference("focusMinutes"); // from Settings, or null
  const [typedMinutes, setTypedMinutes] = useState(null); // null means that you didn't change it
  const plannedMinutes = typedMinutes ?? normalMinutes ?? "";

  // Did you allow notifications? "default" (not asked yet), "granted" or "denied"
  const [permission, setPermission] = useState(canNotify ? Notification.permission : "denied");

  // The floating mini window (null when it is closed) and the message inside it
  const [miniWindow, setMiniWindow] = useState(null);
  const [miniNudge, setMiniNudge] = useState("");

  // The current time in milliseconds. It changes every second while a session runs
  const [now, setNow] = useState(() => Date.now());

  // Until you choose one, the first subject is chosen. That is the one with the soonest exam
  const chosen = subjects.some((s) => s.name === subject) ? subject : subjects[0]?.name;

  // A session with no ended_at is still running
  const running = sessions.find((session) => !session.ended_at);
  const recent = sessions.filter((session) => session.ended_at).slice(0, 3);

  // Time passed = now - start time. Math.max stops it going below zero
  const elapsedSeconds = running
    ? Math.max(0, Math.floor((now - new Date(running.started_at).getTime()) / 1000))
    : 0;

  // How much of the planned time is done, from 0 to 1. Without a plan it stays 0
  const progress = running?.planned_minutes
    ? Math.min(1, elapsedSeconds / (running.planned_minutes * 60))
    : 0;

  // The live timer: while a session runs, update "now" every second
  const isRunning = Boolean(running);
  useEffect(() => {
    if (!isRunning) return;
    // Browsers slow down timers in hidden tabs. The mini window stays visible,
    // so when it is open we use its timer to keep the clock ticking every second
    const clockWindow = miniWindow ?? window;
    const timer = clockWindow.setInterval(() => setNow(Date.now()), 1000);
    return () => clockWindow.clearInterval(timer); // stop ticking when the session ends
  }, [isRunning, miniWindow]);

  // The mini window is a page of its own, so it must hear about dark or light too
  useEffect(() => {
    if (!miniWindow) return;
    const copyLook = () => Object.assign(miniWindow.document.documentElement.dataset, document.documentElement.dataset);
    copyLook();
    window.addEventListener("look", copyLook);
    return () => window.removeEventListener("look", copyLook);
  }, [miniWindow]);

  // Close the mini window when the session ends
  useEffect(() => {
    if (!isRunning || !miniWindow) return;
    return () => miniWindow.close();
  }, [isRunning, miniWindow]);

  // Opens the mini window. The browser only allows this right after a click.
  // Gives back the window, or null if it could not be opened
  async function openMiniWindow() {
    if (!canOpenMiniWindow) return null;
    try {
      const mini = await window.documentPictureInPicture.requestWindow({
        width: 240,
        height: 300,
      });
      // The new window starts empty, so copy this page's CSS into it
      document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
        mini.document.head.append(node.cloneNode(true));
      });
      // "pagehide" happens when the mini window closes, including with its X button
      mini.addEventListener("pagehide", () => setMiniWindow(null));
      setMiniNudge(randomNudge());
      setMiniWindow(mini);
      return mini;
    } catch {
      return null; // the timer still works without the mini window
    }
  }

  // While a session runs, show a nudge when you leave this tab
  useEffect(() => {
    if (!isRunning) return;
    let nudge = null;

    function handleVisibilityChange() {
      if (document.visibilityState === "hidden") {
        nudge = showNudge();
      } else {
        nudge?.close(); // you came back, so tidy the nudge away
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      // The session ended, so stop watching
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      nudge?.close();
    };
  }, [isRunning]);

  // POST: start a session
  async function handleStart(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (!chosen) return;

    // Ask for permission. The browser only shows the question the first time.
    // There is no "await", so the timer starts without waiting for your answer
    if (canNotify) Notification.requestPermission().then(setPermission);

    // Open the mini window now, while the browser still counts this as your click
    const miniPromise = openMiniWindow();

    setNow(Date.now());
    const saved = await send("POST", "/start", {
      subject: chosen,
      topic: topic.trim() || null,
      planned_minutes: plannedMinutes ? Number(plannedMinutes) : null,
    });

    if (saved) {
      setTopic("");
      setTypedMinutes(null);
    } else {
      // The session didn't start, so the mini window isn't needed
      const mini = await miniPromise;
      mini?.close();
    }
  }

  // PATCH: end the running session
  function handleStop() {
    send("PATCH", `/${running.id}/end`);
  }

  return (
    <section className="card two-thirds focus">
      <h3>{running ? `Focusing on ${running.subject}` : "Focus timer"}</h3>
      <p className="focus-clock" role="timer">{formatTimer(elapsedSeconds)}</p>

      {/* No session running: show the form */}
      {!running && subjects.length > 0 && (
        <form className="form" onSubmit={handleStart}>
          <fieldset className="chips">
            <legend className="sr-only">Subject</legend>
            {subjects.map(({ id, name }) => (
              <button
                key={id}
                type="button"
                className="chip"
                aria-pressed={name === chosen}
                onClick={() => setSubject(name)}
              >
                {name}
              </button>
            ))}
          </fieldset>
          <label className="wide">
            Topic, optional
            <input value={topic} onChange={(e) => setTopic(e.target.value)} />
          </label>
          <label className="medium">
            Planned minutes, optional
            <input
              type="number" min="1" max="600"
              value={plannedMinutes} onChange={(e) => setTypedMinutes(e.target.value)}
            />
          </label>
          <button type="submit" className="button main" disabled={saving}>Start</button>
        </form>
      )}
      {!running && !loading && subjects.length === 0 && (
        <p>Add a subject below, then you can start the timer.</p>
      )}

      {/* A session is running: show what it is about, and the buttons */}
      {running && (
        <div className="focus-running">
          <p>
            {running.topic && `${running.topic}. `}
            {running.planned_minutes && `You planned ${formatMinutes(running.planned_minutes)}.`}
          </p>
          <div className="buttons">
            <button type="button" className="button main" onClick={handleStop} disabled={saving}>Stop and save</button>
            {canOpenMiniWindow && !miniWindow && (
              <button type="button" className="quiet-button" onClick={openMiniWindow}>Mini window</button>
            )}
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {/* createPortal draws this inside the mini window instead of on this page */}
      {running && miniWindow && createPortal(
        <div className="focus-mini" style={{ "--part": getPart("study").color }}>
          <div className="focus-mini-card">
            <div className="focus-mini-timer">
              {/* pathLength="1" makes the whole circle count as 1, so the dash is just the progress */}
              <svg viewBox="0 0 120 120" aria-hidden="true">
                <circle cx="60" cy="60" r="55" />
                {progress > 0 && (
                  <circle className="done" cx="60" cy="60" r="55" pathLength="1" strokeDasharray={`${progress} 1`} />
                )}
              </svg>
              <p className="focus-clock">{formatTimer(elapsedSeconds)}</p>
            </div>
            <div className="focus-mini-words">
              <p className="focus-mini-subject">{running.subject}</p>
              {/* If Stop could not save, say so here, because the page may be hidden */}
              {error
                ? <p className="focus-mini-nudge error" role="alert">{error}</p>
                : <p className="focus-mini-nudge">{miniNudge}</p>}
              {/* The same as "Stop and save" on the page. The window closes once the session has ended */}
              <button type="button" className="button main" onClick={handleStop} disabled={saving}>Stop</button>
            </div>
          </div>
        </div>,
        miniWindow.document.body
      )}

      {running && permission === "denied" && (
        <p className="small">Notifications are off, so you won't get a nudge when you leave this tab.</p>
      )}

      {recent.length > 0 && (
        <p className="small focus-recent">
          Before this: {recent.map((s) => `${s.subject} ${formatMinutes(s.actual_minutes)}`).join(", ")}
        </p>
      )}
    </section>
  );
}

export default FocusTimer;
