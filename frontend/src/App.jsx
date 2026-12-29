import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API } from "./api.js";
import AssistantButton from "./AssistantButton.jsx";
import Dock from "./Dock.jsx";
import { getExerciseNames, joinWorkouts } from "./gymSets.js";
import Home from "./Home.jsx";
import { wake } from "./object3d/frames.js";
import { preload } from "./object3d/preload.js";
import PartPage from "./PartPage.jsx";
import { getPart, PARTS } from "./parts.js";
import { printShirt } from "./shirt.js";
import { summarise } from "./summary.js";
import Toast from "./Toast.jsx";
import { reloadAll, useLog, useStatus } from "./useLog.js";
import { useTargets } from "./useTargets.js";

// "lazy": the browser only gets this file when you open Settings
const Settings = lazy(() => import("./Settings.jsx"));

// The addresses of all the lists below
const ALL_LISTS = [
  "assignments", "study-sessions", "subjects", "workouts", "workout-sets", "football", "sports", "meals", "sleep", "tasks", "fun", "targets",
].map((name) => `${API}/${name}`);

// The address bar remembers which part is open: "/#gym" is Gym, and without a # you are home.
// So a refresh keeps your place, and the browser's Back button works
const readAddress = () => getPart(window.location.hash.slice(1));

// "/#settings" is not a part. It lies on top of the page you came from
const isAtSettings = () => window.location.hash === "#settings";

// The time now. It changes every minute. The focus timer counts its own seconds (Ticking.jsx)
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => {
      const time = new Date();
      // Giving back the old time means "nothing changed", and then React doesn't redraw
      setNow((old) => (time.getMinutes() !== old.getMinutes() ? time : old));
    }, 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

// Every list the home page needs. Each one comes from the backend once and is shared by the whole app.
// useMemo keeps the same object until a list really changes. So a page knows when it can stay as it is
function useLists() {
  const assignments = useLog(`${API}/assignments`).items;
  const sessions = useLog(`${API}/study-sessions`).items;
  const subjects = useLog(`${API}/subjects`).items;
  const oldWorkouts = useLog(`${API}/workouts`).items;
  const { items: sets, about: olderSets } = useLog(`${API}/workout-sets`);
  const played = useLog(`${API}/football`).items; // the sessions of every sport
  const sports = useLog(`${API}/sports`).items;
  const meals = useLog(`${API}/meals`).items;
  const sleep = useLog(`${API}/sleep`).items;
  const tasks = useLog(`${API}/tasks`).items;
  const fun = useLog(`${API}/fun`).items;
  const { targets } = useTargets();

  // The older workouts and the new sets, in one list
  const workouts = useMemo(() => joinWorkouts(oldWorkouts, sets), [oldWorkouts, sets]);
  // Every exercise you ever did, also the ones that are only in the older sets
  const exercises = useMemo(
    () => getExerciseNames(joinWorkouts(workouts, olderSets.last_sets ?? [])),
    [workouts, olderSets]
  );
  return useMemo(
    () => ({ assignments, sessions, subjects, workouts, olderSets, exercises, played, sports, meals, sleep, tasks, fun, targets }),
    [assignments, sessions, subjects, workouts, olderSets, exercises, played, sports, meals, sleep, tasks, fun, targets]
  );
}

function App() {
  const [part, setPart] = useState(readAddress);
  // null, or { section } while Settings is open. section says where to scroll to
  const [settings, setSettings] = useState(() => (isAtSettings() ? {} : null));
  const gearRef = useRef(null); // what was clicked to open Settings, to go back to
  const homeRef = useRef(null);
  const stageRef = useRef(null); // moves the big object (object3d/Stage.js)
  const startRef = useRef(null); // what was clicked, so the jump can start there
  const goingBackRef = useRef(false); // true for a moment, while the browser goes back

  const lists = useLists();
  const now = useNow();
  const status = useStatus(ALL_LISTS);
  const words = useMemo(() => summarise(lists, now, status), [lists, now, status]);

  // The Back and Forward buttons of the browser
  useEffect(() => {
    const update = () => {
      goingBackRef.current = false;
      if (isAtSettings()) {
        setSettings({});
        return; // the page under it stays the same
      }
      setSettings(null);
      setPart(readAddress());
    };
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);

  // Print the name on the shirt, and load the other objects while nothing else is happening
  useEffect(() => {
    printShirt();
    document.fonts.load('900 40px "Big Shoulders Display"').then(printShirt); // again, in the right letters
    preload([readAddress()?.object ?? "person", "person", ...PARTS.map(({ object }) => object)]);
  }, []);

  // While the backend is off, try again every 5 seconds. So you can start it later, and the page wakes up
  useEffect(() => {
    if (status !== "offline") return;
    const timer = setInterval(reloadAll, 5000);
    return () => clearInterval(timer);
  }, [status]);

  // start is { button, view }: what was clicked, and which slide to open. Both can be left out.
  // useCallback keeps the same function, so the pages that get it don't have to be drawn again
  const openPart = useCallback((next, start) => {
    const { part } = stageRef.current; // the part that is open now
    if (next === part) {
      stageRef.current.slide(start?.view ?? 0); // it is open already, so only slide
      return;
    }
    startRef.current = start ?? null;
    // From the home page this is a new step, so Back brings you home.
    // Between two parts it replaces the step, so Back doesn't go through all of them
    if (part) window.history.replaceState(window.history.state, "", `#${next.id}`);
    else window.history.pushState({ cameFromHome: true }, "", `#${next.id}`);
    setPart(next);
  }, []);

  const openSettings = useCallback((section) => {
    gearRef.current = document.activeElement;
    window.history.pushState({ cameFromApp: true }, "", "#settings");
    setSettings({ section });
  }, []);

  function closeSettings() {
    if (goingBackRef.current) return;
    if (window.history.state?.cameFromApp) {
      goingBackRef.current = true;
      window.history.back(); // the same as the Back button
    } else {
      window.history.replaceState(null, "", part ? `#${part.id}` : window.location.pathname);
      setSettings(null);
    }
  }

  // When Settings closes, you are back at the gear that you clicked
  const isInSettings = settings !== null;
  useEffect(() => {
    if (!isInSettings) return;
    return () => {
      gearRef.current?.focus({ preventScroll: true });
      wake(); // draw what changed in the meantime, like the name on the shirt
    };
  }, [isInSettings]);

  function goHome() {
    if (goingBackRef.current) return; // pressing Escape twice must not go back twice
    if (window.history.state?.cameFromHome) {
      goingBackRef.current = true;
      window.history.back(); // the same as the Back button
    } else {
      window.history.replaceState(null, "", window.location.pathname);
      setPart(null);
    }
  }

  return (
    <div className="app">
      {/* "inert": while Settings is on top, nothing under it can be clicked or reached with Tab */}
      <div inert={isInSettings}>
        <Home ref={homeRef} now={now} words={words} lists={lists} onOpen={openPart} onSettings={openSettings} />
        <PartPage
          part={part}
          isCovered={isInSettings}
          startRef={startRef}
          homeRef={homeRef}
          stageRef={stageRef}
          now={now}
          words={words}
          lists={lists}
          onOpen={openPart}
          onHome={goHome}
          onSettings={openSettings}
        />
        <Dock part={part} onPick={openPart} />
      </div>
      <Suspense>
        {isInSettings && <Settings section={settings.section} onBack={closeSettings} />}
      </Suspense>
      <AssistantButton color={part?.color} />

      <Toast />

      {status === "offline" && (
        <div className="offline" role="alert">
          <span>Can't reach the backend, so nothing can be loaded or saved. Start it and this page wakes up by itself.</span>
          <button type="button" className="button" onClick={reloadAll}>Try now</button>
        </div>
      )}
    </div>
  );
}

export default App;
