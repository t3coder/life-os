import { WeekCard } from "./Charts.jsx";
import { formatMinutes, formatShortTime, getDay } from "./dates.js";
import Object3D from "./object3d/Object3D.jsx";
import { PARTS } from "./parts.js";
import { NightsCard } from "./Sleep.jsx";
import { getObject } from "./sportLooks.js";
import { getSets, getStudyMinutes, getTotal } from "./summary.js";
import { BigNumber } from "./Ticking.jsx";
import { DueSoon, Exams, SoFar, TopThree } from "./Today.jsx";

// Every part on one page: a tile for each part, today's work, and the last 7 days
function Complete({ now, words, lists, sport, onOpen }) {
  const { sessions, workouts, played, meals, sleep, subjects, targets } = lists;
  const today = getDay(now);

  return (
    <>
      <div className="tiles">
        {PARTS.map((part) => (
          <button
            key={part.id}
            type="button"
            className="card tile"
            onClick={() => onOpen(part, { view: 0 })}
          >
            <Object3D name={getObject(part, sport)} />
            <span>{part.name}</span>
            <b><BigNumber words={words[part.id]} /></b>
            <span className="dim">{words[part.id].label}</span>
          </button>
        ))}
      </div>

      <TopThree today={today} />
      <DueSoon today={today} />
      <SoFar today={today} lists={lists} onOpen={onOpen} />
      <WeekCard
        className="card third" title="Study, last 7 days" now={now} format={formatShortTime}
        getValue={(day) => getStudyMinutes(sessions, day)} target={targets.study_minutes}
      />
      <Exams today={today} subjects={subjects} onOpen={onOpen} />
      <WeekCard title="Gym sets, last 7 days" now={now} getValue={(day) => getSets(workouts, day)} />
      <WeekCard
        title="Sports, last 7 days" now={now} format={formatMinutes}
        getValue={(day) => getTotal(played, "minutes", day)}
      />
      <WeekCard
        title="Protein, last 7 days" now={now} format={(n) => `${Math.round(n)} g`}
        getValue={(day) => getTotal(meals, "protein_g", day)} target={targets.protein_g}
      />
      <NightsCard className="card half" nights={sleep} now={now} />
    </>
  );
}

export default Complete;
