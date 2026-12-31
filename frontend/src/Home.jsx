import { memo, useEffect } from "react";
import { account } from "./account.js";
import GearButton from "./GearButton.jsx";
import { startHomeMotion } from "./homeMotion.js";
import Logo from "./Logo.jsx";
import Object3D from "./object3d/Object3D.jsx";
import { LESS_MOTION } from "./object3d/frames.js";
import { PARTS } from "./parts.js";
import { usePreference } from "./preferences.js";
import { getObject } from "./sportLooks.js";
import { ShortWords } from "./Ticking.jsx";
import WeekGrid from "./WeekGrid.jsx";
import "./Home.css";

// The first page. You scroll past the person and his labels, and then come the boxes.
// onOpen(part, start) opens a part. "start" says what was clicked, so the jump can begin there
function Home({ ref, now, words, lists, sport, onOpen, onSettings }) {
  // The scrolling itself is plain JavaScript (homeMotion.js), because it runs on every frame
  useEffect(() => startHomeMotion(ref.current), [ref]);

  const weekday = now.toLocaleDateString("en-GB", { weekday: "long" });
  const date = now.toLocaleDateString("en-GB", { day: "numeric", month: "long" });

  function scrollToLabels() {
    const home = ref.current;
    home.scrollTo({ top: home.clientHeight * 1.75, behavior: LESS_MOTION ? "instant" : "smooth" });
  }

  // A right click goes straight to the dashboard
  function openDashboard(event, part) {
    event.preventDefault();
    onOpen(part, { button: event.currentTarget, view: 1 });
  }

  return (
    <main ref={ref} className="home" tabIndex={-1}>
      <header className="home-bar">
        <p className="home-name"><b><Logo /> Tracko</b> <span className="date">{date}</span></p>
        {account.is_demo && <span className="demo-note">Demo, with made-up data</span>}
        <div className="bar-buttons">
          <button type="button" className="quiet-button" onClick={() => onOpen(PARTS[0], { view: 2 })}>
            Overview
          </button>
          <GearButton onClick={onSettings} />
        </div>
      </header>

      {/* This area is 3 screens tall, but the stage inside it stays in view while you scroll */}
      <div className="home-tall">
        <div className="home-stage">
          <div className="home-light" />
          <h1 className="home-word" style={{ "--letters": weekday.length }}>{weekday}</h1>
          <div className="home-person">
            <Object3D
              name={usePreference("character")}
              upright
              label="A footballer with a ball and a book, and a dumbbell and a game controller on the floor"
            />
          </div>

          {PARTS.map((part) => (
            <button
              key={part.id}
              type="button"
              className={`label ${part.label.side}`}
              data-top={part.label.top}
              data-reach={part.label.reach}
              onClick={(event) => onOpen(part, { button: event.currentTarget })}
              onContextMenu={(event) => openDashboard(event, part)}
            >
              <b>{part.name}</b>
              <span><ShortWords words={words[part.id]} /></span>
            </button>
          ))}

          <div className="home-intro">
            <p>Your day in one place: study, gym, sports, food, sleep and fun.</p>
            <div className="buttons">
              <button type="button" className="button main" onClick={scrollToLabels}>Scroll down</button>
            </div>
          </div>
        </div>
      </div>

      <section className="home-boxes">
        <h2>All parts</h2>
        <div className="boxes">
          {PARTS.map((part) => (
            <button
              key={part.id}
              type="button"
              className="box"
              data-part={part.id}
              onClick={(event) => onOpen(part, { button: event.currentTarget })}
              onContextMenu={(event) => openDashboard(event, part)}
            >
              <Object3D name={getObject(part, sport)} />
              <span className="box-text">
                <b>{part.name}</b>
                <span><ShortWords words={words[part.id]} /></span>
              </span>
            </button>
          ))}
          <button type="button" className="wide-box" onClick={() => onOpen(PARTS[0], { view: 2 })}>
            <span>
              <b>Overview</b>
              <span className="dim">Everything on one page</span>
            </span>
            <WeekGrid lists={lists} now={now} />
          </button>
        </div>
      </section>
    </main>
  );
}

// memo: only draw it again when one of its props changed
export default memo(Home);
