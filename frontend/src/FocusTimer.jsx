import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import "./FocusTimer.css";

const API_URL = "http://127.0.0.1:8001/study-sessions";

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
    const nudge = new Notification("Back to focusing?", { body: randomNudge() });
    nudge.onclick = () => window.focus(); // clicking it brings you back to this tab
    return nudge;
  } catch {
    return null; // some phone browsers don't allow this kind of notification
  }
}

// Turns a number of seconds into "00:25:09" (hours:minutes:seconds)
function formatTime(totalSeconds) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((n) => String(n).padStart(2, "0")).join(":");
}

function FocusTimer() {
  // All study sessions from the backend, newest first
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false); // true while Start or Stop is being saved

  // What is typed in the form
  const [subject, setSubject] = useState("");
  const [topic, setTopic] = useState("");
  const [plannedMinutes, setPlannedMinutes] = useState("");

  // Did you allow notifications? "default" (not asked yet), "granted" or "denied"
  const [permission, setPermission] = useState(canNotify ? Notification.permission : "denied");

  // The floating mini window (null when it is closed) and the message inside it
  const [miniWindow, setMiniWindow] = useState(null);
  const [miniNudge, setMiniNudge] = useState("");

  // The current time in milliseconds. It changes every second while a session runs
  const [now, setNow] = useState(() => Date.now());

  // A session with no ended_at is still running
  const running = sessions.find((session) => !session.ended_at);
  const recent = sessions.filter((session) => session.ended_at).slice(0, 5);

  // Time passed = now - start time. Math.max stops it going below zero
  const elapsedSeconds = running
    ? Math.max(0, Math.floor((now - new Date(running.started_at).getTime()) / 1000))
    : 0;

  // GET: load all sessions
  function loadSessions() {
    return fetch(API_URL)
      .then((res) => {
        if (!res.ok) throw new Error("Request failed");
        return res.json();
      })
      .then((data) => {
        setSessions(data);
        setError("");
      })
      .catch(() => setError("Could not load study sessions. Is the backend running?"))
      .finally(() => setLoading(false));
  }

  // Load once when the page opens. A session that is still running carries on
  useEffect(() => {
    loadSessions();
  }, []);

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
        width: 300,
        height: 180,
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

  // Send Start or Stop to the backend, then load the fresh list.
  // Gives back true if it worked and false if it didn't
  async function sendChange(url, method, body) {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: method,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      // 404 (session not found) and 409 (already running or already ended) mean
      // this page is out of date. Loading the list again fixes that
      const outOfDate = res.status === 404 || res.status === 409;
      if (!res.ok && !outOfDate) throw new Error("Request failed");
      await loadSessions();
      return res.ok;
    } catch {
      setError("Could not save that. Please try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  // POST: start a session
  async function handleStart(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (!subject.trim()) return;

    // Ask for permission. The browser only shows the question the first time.
    // There is no "await", so the timer starts without waiting for your answer
    if (canNotify) Notification.requestPermission().then(setPermission);

    // Open the mini window now, while the browser still counts this as your click
    const miniPromise = openMiniWindow();

    const saved = await sendChange(`${API_URL}/start`, "POST", {
      subject: subject.trim(),
      topic: topic.trim() || null,
      planned_minutes: plannedMinutes ? Number(plannedMinutes) : null,
    });

    if (saved) {
      setSubject("");
      setTopic("");
      setPlannedMinutes("");
    } else {
      // The session didn't start, so the mini window isn't needed
      const mini = await miniPromise;
      mini?.close();
    }
  }

  // PATCH: end the running session
  function handleStop() {
    sendChange(`${API_URL}/${running.id}/end`, "PATCH");
  }

  return (
    <section className="focus-timer">
      <h2>Focus Timer</h2>

      {error && <p className="focus-error" role="alert">{error}</p>}
      {loading && <p>Loading...</p>}

      {/* No session running: show the form */}
      {!loading && !running && (
        <form className="focus-form" onSubmit={handleStart}>
          <label>
            Subject
            <input value={subject} onChange={(e) => setSubject(e.target.value)} required />
          </label>
          <label>
            Topic
            <input value={topic} onChange={(e) => setTopic(e.target.value)} />
          </label>
          <label>
            Planned minutes
            <input
              type="number"
              min="1"
              max="600"
              value={plannedMinutes}
              onChange={(e) => setPlannedMinutes(e.target.value)}
            />
          </label>
          <button type="submit" disabled={busy}>Start</button>
        </form>
      )}

      {/* A session is running: show the live timer */}
      {running && (
        <div className="focus-running">
          <div className="focus-info">
            <h3>{running.subject}</h3>
            {running.topic && <p>{running.topic}</p>}
            {running.planned_minutes && <p>Planned: {running.planned_minutes} min</p>}
          </div>
          <p className="focus-clock">{formatTime(elapsedSeconds)}</p>
          {canOpenMiniWindow && !miniWindow && (
            <button type="button" onClick={openMiniWindow}>Mini window</button>
          )}
          <button type="button" onClick={handleStop} disabled={busy}>Stop</button>
        </div>
      )}

      {/* createPortal draws this inside the mini window instead of on this page */}
      {running && miniWindow && createPortal(
        <div className="focus-mini">
          <p className="focus-mini-subject">{running.subject}</p>
          <p className="focus-clock">{formatTime(elapsedSeconds)}</p>
          <p className="focus-mini-nudge">{miniNudge}</p>
        </div>,
        miniWindow.document.body
      )}

      {running && permission === "denied" && (
        <p className="focus-hint">
          Notifications are off, so you won't get a nudge when you leave this tab.
        </p>
      )}

      {recent.length > 0 && (
        <>
          <h3 className="focus-recent-title">Recent sessions</h3>
          <ul className="focus-recent">
            {recent.map((session) => (
              <li key={session.id}>
                <span>
                  {session.subject}
                  {session.topic && ` - ${session.topic}`}
                </span>
                <span className="focus-minutes">
                  {session.actual_minutes} min
                  {session.planned_minutes && ` (planned ${session.planned_minutes})`}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export default FocusTimer;
