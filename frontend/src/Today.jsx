import { useState } from "react";
import { API } from "./api.js";
import { Meter } from "./Charts.jsx";
import { daysUntil, formatMinutes, getDay, getLastDays } from "./dates.js";
import { getPart } from "./parts.js";
import RemoveButton from "./RemoveButton.jsx";
import { getDue, getSets, getStudyMinutes, getTotal, sayDueDay } from "./summary.js";
import Todos from "./Todos.jsx";
import { useLog } from "./useLog.js";
import WeekGrid from "./WeekGrid.jsx";

// The dashboard for today: your top 3, what is due, and how the day is going
function Today({ now, lists, onOpen, onSettings }) {
  const today = getDay(now);
  return (
    <>
      <TopThree today={today} />
      <DueSoon today={today} />
      <Todos today={today} />
      <SoFar today={today} lists={lists} onOpen={onOpen} />
      <section className="card third">
        <h3>Last 7 days</h3>
        <WeekGrid lists={lists} now={now} />
        <p className="dim small">A filled dot means you logged something.</p>
      </section>
      <Exams today={today} subjects={lists.subjects} onOpen={onOpen} />
      <p className="full dim small">
        Your daily targets are in <button type="button" className="link" onClick={() => onSettings("targets")}>Settings</button>.
      </p>
    </>
  );
}

// The three most important things for today. The backend doesn't allow a fourth one
export function TopThree({ today }) {
  const { items, loading, saving, error, addItem, updateItem, removeItem } = useLog(`${API}/tasks`);
  const [title, setTitle] = useState("");
  const tasks = items.filter((task) => task.date === today);
  const isFull = tasks.length === 3;

  // What you didn't finish yesterday, so you can take it to today with one tap
  const yesterday = getLastDays(2, today)[0];
  const unfinished = items.filter(
    (task) => task.date === yesterday && !task.done && !tasks.some((other) => other.title === task.title)
  );

  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (!title.trim()) return;
    const saved = await addItem({ date: today, title: title.trim() });
    if (saved) setTitle("");
  }

  return (
    <section className="card two-thirds">
      <h3>Top 3 for today</h3>
      <ul className="rows">
        {tasks.map((task) => (
          <li key={task.id} className="row">
            <button
              type="button"
              className="tick"
              aria-pressed={task.done}
              onClick={() => updateItem(task.id, { done: !task.done })}
            >
              {task.title}
            </button>
            <RemoveButton name={task.title} onClick={() => removeItem(task, task.title)} />
          </li>
        ))}
      </ul>
      {!loading && !isFull && (
        <form className="one-line" onSubmit={handleAdd}>
          <input
            aria-label="A task for today"
            placeholder={tasks.length === 0 ? "Most important task" : "Next task"}
            maxLength="80"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <button type="submit" className="button main" disabled={saving}>Add</button>
        </form>
      )}
      {!isFull && unfinished.length > 0 && (
        <div className="quick">
          <h4>Not finished yesterday</h4>
          <div className="chips">
            {unfinished.map((task) => (
              <button key={task.id} type="button" className="chip" onClick={() => addItem({ date: today, title: task.title })}>
                {task.title}
              </button>
            ))}
          </div>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

// The next assignments. Tick one here and it is done everywhere
export function DueSoon({ today }) {
  const { items, loading, updateItem } = useLog(`${API}/assignments`);
  const due = getDue(items).slice(0, 4);

  return (
    <section className="card third">
      <h3>Due soon</h3>
      <ul className="rows">
        {due.map((assignment) => (
          <li key={assignment.id} className="row">
            <button
              type="button"
              className="tick"
              aria-pressed="false"
              onClick={() => updateItem(assignment.id, { done: true })}
            >
              <span>
                {assignment.title}
                <small className={daysUntil(assignment.due_date, today) < 0 ? "late" : undefined}>
                  {assignment.subject && `${assignment.subject}, `}{sayDueDay(assignment.due_date, today)}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {!loading && due.length === 0 && <p className="dim">Nothing is due. Add assignments on the Study page.</p>}
    </section>
  );
}

// Study, food, training and sleep in one place. Tap a line to open its page
export function SoFar({ today, lists, onOpen }) {
  const { sessions, workouts, played, meals, sleep, targets } = lists;
  const sets = getSets(workouts, today);
  const minutesPlayed = getTotal(played, "minutes", today);
  const slept = getTotal(sleep, "hours", today) * 60;
  const grams = (n) => `${Math.round(n)} g`;
  const plain = (n) => Math.round(n).toLocaleString("en-IN");

  // value, target and how to write them. A line without a target only shows the number
  const lines = [
    { id: "study", name: "Study", value: getStudyMinutes(sessions, today), target: targets.study_minutes, format: formatMinutes },
    { id: "food", name: "Protein", value: getTotal(meals, "protein_g", today), target: targets.protein_g, format: grams },
    { id: "food", name: "Calories", value: getTotal(meals, "calories", today), target: targets.calories, format: plain },
    { id: "sleep", name: "Sleep", value: slept, target: targets.sleep_hours * 60, format: formatMinutes, none: "Not logged" },
    { id: "gym", name: "Gym", value: sets, format: (n) => `${n} sets`, none: "Not today" },
    { id: "sports", name: "Sports", value: minutesPlayed, format: formatMinutes, none: "Not today" },
  ];

  return (
    <section className="card two-thirds">
      <h3>Today so far</h3>
      <div className="so-far">
        {lines.map(({ id, name, value, target, format, none }) => (
          <button
            key={name}
            type="button"
            onClick={() => onOpen(getPart(id), { view: 1 })}
          >
            <span>{name}</span>
            {target > 0 ? <Meter value={value} target={target} /> : <span />}
            <span>
              <b>{value === 0 && none ? none : format(value)}</b>
              {target > 0 && <span className="dim"> of {format(target)}</span>}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function Exams({ today, subjects, onOpen }) {
  const exams = subjects.filter((s) => s.exam_date && daysUntil(s.exam_date, today) >= 0);
  if (exams.length === 0) return null;

  return (
    <section className="card full">
      <h3>Exams coming up</h3>
      <div className="chips">
        {exams.map((subject) => {
          const days = daysUntil(subject.exam_date, today);
          return (
            <button key={subject.id} type="button" className="chip" onClick={() => onOpen(getPart("study"), { view: 1 })}>
              <b>{subject.name}</b> {days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`}
            </button>
          );
        })}
      </div>
    </section>
  );
}

export default Today;
