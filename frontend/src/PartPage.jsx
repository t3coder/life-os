import { useEffect, useRef, useState } from "react";
import Complete from "./Complete.jsx";
import Food from "./Food.jsx";
import Fun from "./Fun.jsx";
import GearButton from "./GearButton.jsx";
import Gym from "./Gym.jsx";
import { Stage } from "./object3d/Stage.js";
import { PARTS } from "./parts.js";
import Sleep from "./Sleep.jsx";
import Sports from "./Sports.jsx";
import Study from "./Study.jsx";
import Today from "./Today.jsx";
import { useControls } from "./useControls.js";
import "./PartPage.css";

// What each dashboard is about, and the component that shows it
const DASHBOARDS = {
  today: { title: "Tasks, targets and progress", Dashboard: Today },
  study: { title: "Timer, exams and assignments", Dashboard: Study },
  gym: { title: "Sets, reps and weights", Dashboard: Gym },
  sports: { title: "Sessions, minutes and calories", Dashboard: Sports },
  food: { title: "Protein and calories", Dashboard: Food },
  sleep: { title: "Nights and averages", Dashboard: Sleep },
  fun: { title: "Movies and games", Dashboard: Fun },
};

// The page of one part. It has three slides next to each other:
//   1. the front: the big object and the most important number
//   2. the dashboard of this part
//   3. the overview, with every part
//
// part is where you want to be, or null for the home page.
// isCovered is true while Settings lies on top.
// shown is the part on the screen. The two are different for a moment, while the old object flies away
function PartPage({ part, isCovered, startRef, homeRef, stageRef, now, words, lists, onOpen, onHome, onSettings }) {
  const pageRef = useRef(null);
  const [shown, setShown] = useState(part ?? PARTS[0]);

  // Stage.js moves the big object around. React creates it once and cleans it up
  useEffect(() => {
    const stage = new Stage(homeRef.current, pageRef.current, setShown);
    stageRef.current = stage;
    return () => stage.destroy();
  }, [homeRef, stageRef]);

  // When the address changes, tell the stage to go there
  useEffect(() => {
    stageRef.current.goTo(part, startRef.current ?? {});
    startRef.current = null;
  }, [part, startRef, stageRef]);

  const { handleWheel, handleTouchStart, handleTouchEnd } = useControls({ part, isCovered, stageRef, onOpen, onHome });

  const { label, big, sentence, facts } = words[shown.id];
  const hasTail = /[gpqy/]/.test(big); // letters that hang below the line need more room
  const date = now.toLocaleDateString("en-GB", { day: "numeric", month: "long" });
  const slide = (number) => stageRef.current.slide(number);

  return (
    <div
      ref={pageRef}
      className="part-page"
      data-shown={shown.id}
      style={{ "--part": (part ?? shown).color }} // on the way home it keeps its own colour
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
            <h2 className={hasTail ? "words-big has-tail" : "words-big"} style={{ "--letters": big.length }}>
              {big}
            </h2>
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
            {/* All the dashboards stay on the page and only one is visible. That way the focus timer
                and what you typed in a form are still there when you come back */}
            {PARTS.map(({ id }) => {
              const { Dashboard } = DASHBOARDS[id];
              return (
                <div key={id} className="cards" hidden={id !== shown.id}>
                  <Dashboard now={now} lists={lists} onOpen={onOpen} onSettings={onSettings} />
                </div>
              );
            })}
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
              <Complete now={now} words={words} lists={lists} onOpen={onOpen} />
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
