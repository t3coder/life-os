import { useCallback, useEffect, useState } from "react";
import { CHARACTERS } from "./characters.js";
import MovingPerson from "./moving/MovingPerson.jsx";
import { LESS_MOTION } from "./object3d/frames.js";
import Object3D from "./object3d/Object3D.jsx";
import { preload } from "./object3d/preload.js";
import { PARTS, getPart } from "./parts.js";
import { setPreference, usePreference } from "./preferences.js";
import "./Showcase.css";

// What you can do in each part, in a few words
const LINES = {
  today: "Pick your top 3 and see what is due.",
  study: "A focus timer, exams and assignments.",
  gym: "Every set, and what you lifted last time.",
  sports: "Minutes, goals and calories.",
  food: "Type what you ate. It finds the calories.",
  sleep: "Your last 7 nights at a glance.",
  fun: "A movie or game that fits your free time.",
};

// What the man and the woman do here, and what you can do with them
const ACTS = {
  person: { part: getPart("sports"), title: "Football", unit: "in a row", tip: "Grab the ball and throw it.", label: "A man who keeps a football in the air" },
  woman: { part: getPart("gym"), title: "Gym", unit: "reps", tip: "Tap her to go faster.", label: "A woman who lifts two dumbbells" },
};

// The 3D side of the login page. The arrows slide between the man and the woman, and the one you leave
// here is your character in the app. The small objects below are the parts: click one to see it big
function Showcase() {
  const character = usePreference("character");
  const place = CHARACTERS.findIndex(([name]) => name === character); // 0 is the man, 1 is the woman
  const [part, setPart] = useState(null); // null: you see the man or the woman
  const [counts, setCounts] = useState({ person: 0, woman: 0 }); // kicks in a row, and reps
  const [canMove, setCanMove] = useState(!LESS_MOTION && !navigator.connection?.saveData);
  const act = ACTS[character];

  // The ones you see on the home page after this. If they stand still here, the other one is needed too
  useEffect(() => {
    preload(canMove ? [character] : CHARACTERS.map(([name]) => name));
  }, [canMove, character]);

  // These stay the same function, because a new one would start the movement again
  const countKicks = useCallback((person) => setCounts((old) => ({ ...old, person })), []);
  const countReps = useCallback((woman) => setCounts((old) => ({ ...old, woman })), []);
  const standStill = useCallback(() => setCanMove(false), []);

  const go = (to) => setPreference("character", CHARACTERS[to][0]);

  return (
    <section className="showcase" aria-label="What is in Tracko" style={{ "--part": part?.color ?? "var(--ink)" }}>
      <div className="showcase-view">
        <div className="showcase-window">
          {/* They stand next to each other, and the whole row slides */}
          <div className="showcase-track" style={{ "--place": place }} hidden={part !== null}>
            {CHARACTERS.map(([name, words], i) => (
              <div key={name} className="showcase-stage is-person" inert={i !== place}>
                {canMove ? (
                  <MovingPerson
                    name={name} label={ACTS[name].label} isActive={i === place} onFail={standStill}
                    onCount={name === "person" ? countKicks : countReps}
                  />
                ) : (
                  <Object3D name={name} upright label={`${words} in football clothes, with a ball and a book`} />
                )}
              </div>
            ))}
          </div>
          {part && (
            <div className="showcase-stage" key={part.id}>
              <Object3D name={part.object} label={part.name} />
            </div>
          )}
        </div>
        {!part && place > 0 && (
          <button type="button" className="round-button left" aria-label={CHARACTERS[place - 1][1]} onClick={() => go(place - 1)} />
        )}
        {!part && place < CHARACTERS.length - 1 && (
          <button type="button" className="round-button right" aria-label={CHARACTERS[place + 1][1]} onClick={() => go(place + 1)} />
        )}
      </div>

      {part || !canMove ? (
        <p className="showcase-words" aria-live="polite">
          <b>{part ? part.name : "Your character"}</b>{" "}
          <span className="dim">{part ? LINES[part.id] : "Drag to turn, arrow to change."}</span>
        </p>
      ) : (
        <p className="showcase-words" style={{ "--part": act.part.color }}>
          <b>{act.title}</b> <span aria-hidden="true">{counts[character]} {act.unit}.</span>{" "}
          <span className="dim">{act.tip}</span>
        </p>
      )}

      <div className="showcase-row">
        {[null, ...PARTS].map((one) => (
          <button
            key={one?.id ?? "character"}
            type="button"
            aria-label={one?.name ?? "Your character"}
            aria-pressed={one === part}
            style={{ "--part": one?.color ?? "var(--ink)" }}
            onClick={() => setPart(one)}
          >
            <img src={`/shots/${one?.object ?? character}.webp`} alt="" />
          </button>
        ))}
      </div>
    </section>
  );
}

export default Showcase;
