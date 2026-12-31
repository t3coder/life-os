import { lazy, memo, startTransition, Suspense, useEffect, useRef, useState } from "react";
import GearButton from "./GearButton.jsx";
import { Stage } from "./object3d/Stage.js";
import { PARTS } from "./parts.js";
import { BigTitle } from "./Ticking.jsx";
import TipCard from "./TipCard.jsx";
import { useControls } from "./useControls.js";
import "./PartPage.css";

// What each dashboard is about, the component that shows it, and which lists from App.jsx it uses.
// The browser only gets the file of a dashboard when you open that part ("lazy")
const DASHBOARDS = {
  today: {
    title: "Tasks, targets and progress",
    Dashboard: lazy(() => import("./Today.jsx")),
    uses: ["sessions", "workouts", "played", "meals", "sleep", "subjects", "targets"],
  },
  study: {
    title: "Timer, exams and assignments",
    Dashboard: lazy(() => import("./Study.jsx")),
    uses: ["sessions", "subjects", "targets"],
  },
  gym: { title: "Sets, reps and weights", Dashboard: lazy(() => import("./Gym.jsx")), uses: ["workouts", "exercises"] },
  sports: { title: "Sessions, minutes and calories", Dashboard: lazy(() => import("./Sports.jsx")), uses: [] },
  food: { title: "Protein and calories", Dashboard: lazy(() => import("./Food.jsx")), uses: [] },
  sleep: { title: "Nights and averages", Dashboard: lazy(() => import("./Sleep.jsx")), uses: [] },
  fun: { title: "Movies and games", Dashboard: lazy(() => import("./Fun.jsx")), uses: [] },
};
const Complete = lazy(() => import("./Complete.jsx"));
const Overview = memo(Complete);

// One dashboard. The second function says when it can stay as it is: if nothing that it uses has changed
const OneDashboard = memo(
  function OneDashboard({ id, ...props }) {
    const { Dashboard } = DASHBOARDS[id];
    return <Dashboard {...props} />;
  },
  (before, after) => ["now", "pickedSport", "onOpen", "onPickSport", "onSettings"].every((name) => before[name] === after[name])
    && DASHBOARDS[after.id].uses.every((name) => before.lists[name] === after.lists[name])
);

// The page of one part. It has three slides next to each other:
//   1. the front: the big object and the most important number
//   2. the dashboard of this part
//   3. the overview, with every part
//
// part is where you want to be, or null for the home page.
// isCovered is true while Settings lies on top.
// shown is the part on the screen. The two are different for a moment, while the old object flies away
// sport is your sport of the moment, and it decides which object Sports shows
function PartPage({
  part, sport, pickedSport, isCovered, startRef, homeRef, stageRef, now, words, lists, onOpen, onPickSport, onHome, onSettings,
}) {
  const pageRef = useRef(null);
  const [shown, setShown] = useState(part ?? PARTS[0]);
  const [opened, setOpened] = useState([]); // the parts you have opened since the page loaded

  // Stage.js moves the big object around. React creates it once and cleans it up
  useEffect(() => {
    function show(next) {
      setShown(next);
      // "startTransition": this can wait a moment, because the object must keep flying smoothly
      startTransition(() => setOpened((ids) => (ids.includes(next.id) ? ids : [...ids, next.id])));
    }
    const stage = new Stage(homeRef.current, pageRef.current, show);
    stageRef.current = stage;
    return () => stage.destroy();
  }, [homeRef, stageRef]);

  useEffect(() => stageRef.current.setSport(sport), [sport, stageRef]);

  // When the address changes, tell the stage to go there
  useEffect(() => {
    stageRef.current.goTo(part, startRef.current ?? {});
    startRef.current = null;
  }, [part, startRef, stageRef]);

  const { handleWheel, handleTouchStart, handleTouchEnd } = useControls({ part, isCovered, stageRef, onOpen, onHome });

  // While the focus timer runs, the Study dashboard is always there, because it sends the nudges
  const isFocusing = lists.sessions.some((session) => !session.ended_at);
  const isNeeded = (id) => opened.includes(id) || (id === "study" && isFocusing);

  const { label, sentence, facts } = words[shown.id];
  const date = now.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  const slide = (number) => stageRef.current.slide(number);

  return (
    <div
      ref={pageRef}
      className="part-page"
      data-shown={shown.id}
      style={{ "--part": shown.color }}
      onWheel={handleWheel}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="part-backdrop"><div className="part-glow" /></div>

      <div className="track" tabIndex={-1}>
        <section className="front" aria-label={shown.name}>
          <header className="front-bar">
            <span className="date">{date}</span>
            <div className="dashboard-buttons">
              <button type="button" className="round-button up" aria-label="All parts" onClick={onHome} />
              <GearButton onClick={onSettings} />
            </div>
          </header>
          <div className="front-slot" />
          <div className="words">
            <p className="words-label">{label}</p>
            <BigTitle words={words[shown.id]} />
            <p className="words-sentence">{sentence}</p>
            <dl className="words-facts">
              {facts.map(([value, name]) => (
                <div key={name}>
                  <dd>{value}</dd>
                  <dt>{name}</dt>
                </div>
              ))}
            </dl>
            <div className="words-buttons">
              <button type="button" className="button main" onClick={() => slide(1)}>
                Open {shown.name.toLowerCase()}
              </button>
              <span className="dim">
                Drag to turn. Scroll for the next part.
              </span>
            </div>
          </div>
        </section>

        <section className="dashboard" aria-label={`${shown.name} dashboard`}>
          <header className="dashboard-head">
            <div className="corner-slot" />
            {/* A new key makes React draw the title again, so it fades in */}
            <div key={shown.id} className="fade-in">
              <h2>{shown.name}</h2>
              <p>{DASHBOARDS[shown.id].title}</p>
            </div>
            <div className="dashboard-buttons">
              <button type="button" className="round-button left" aria-label="Back to the object" onClick={() => slide(0)} />
              <button type="button" className="quiet-button" onClick={() => slide(2)}>Overview</button>
              <GearButton onClick={onSettings} />
            </div>
          </header>
          <div className="dashboard-body">
            {/* A dashboard that you opened stays on the page, and only one is visible. That way the focus
                timer and what you typed in a form are still there when you come back */}
            {PARTS.map(({ id, color }) => (
              // Each one keeps its own colour, also while it fades out
              <div key={id} className="cards" style={{ "--part": color }} hidden={id !== shown.id}>
                {isNeeded(id) && <TipCard part={id} />}
                <Suspense>
                  {isNeeded(id) && (
                    <OneDashboard
                      id={id} now={now} lists={lists} pickedSport={pickedSport}
                      onOpen={onOpen} onPickSport={onPickSport} onSettings={onSettings}
                    />
                  )}
                </Suspense>
              </div>
            ))}
          </div>
        </section>

        <section className="dashboard complete" aria-label="Overview">
          <header className="dashboard-head">
            <div>
              <h2>Overview</h2>
              <p>All parts on one page</p>
            </div>
            <div className="dashboard-buttons">
              <button type="button" className="round-button left" aria-label="Back" onClick={() => slide(1)} />
              <button type="button" className="round-button up" aria-label="All parts" onClick={onHome} />
              <GearButton onClick={onSettings} />
            </div>
          </header>
          <div className="dashboard-body">
            <div className="cards">
              <Suspense>
                {opened.length > 0 && <Overview now={now} words={words} lists={lists} sport={sport} onOpen={onOpen} />}
              </Suspense>
            </div>
          </div>
        </section>
      </div>

      <div className="big-object">
        <div className="float"><div className="object3d" /></div>
      </div>
    </div>
  );
}

export default PartPage;
