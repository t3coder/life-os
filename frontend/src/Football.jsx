import { useState } from "react";
import { API } from "./api.js";
import { WeekCard } from "./Charts.jsx";
import { formatDate, formatMinutes, getDay, getLastDays } from "./dates.js";
import LongList from "./LongList.jsx";
import RemoveButton from "./RemoveButton.jsx";
import { getTotal } from "./summary.js";
import { reload, useLog } from "./useLog.js";

const API_URL = `${API}/football`;
const TYPES = { training: "Training", match: "Match", other: "Other" };

// "Training, 1h 30m"
function describe(session) {
  return `${TYPES[session.type] ?? session.type}, ${formatMinutes(session.minutes)}`;
}

// "2 goals, 1 assist", or nothing if there were none
function sayGoals({ goals, assists }) {
  const parts = [];
  if (goals > 0) parts.push(goals === 1 ? "1 goal" : `${goals} goals`);
  if (assists > 0) parts.push(assists === 1 ? "1 assist" : `${assists} assists`);
  return parts.join(", ");
}

function Football({ now }) {
  const { items, loading, saving, error, addItem, removeItem } = useLog(API_URL);
  const today = getDay(now);

  // What is typed in the form
  const [date, setDate] = useState(null); // null means today
  const [type, setType] = useState("training");
  const [minutes, setMinutes] = useState("");
  const [goals, setGoals] = useState("0");
  const [assists, setAssists] = useState("0");
  const [notes, setNotes] = useState("");

  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    const saved = await addItem({
      date: date ?? today,
      type: type,
      minutes: Number(minutes), // form boxes give text, so turn it into a number
      goals: Number(goals),
      assists: Number(assists),
      notes: notes.trim() || null,
    });

    // Only empty the form if it was saved
    if (saved) {
      setMinutes("");
      setGoals("0");
      setAssists("0");
      setNotes("");
    }
  }

  // The sessions you do most, each one once. One tap logs the same again for today
  const usual = [];
  for (const session of items) {
    const isNew = !usual.some((other) => describe(other) === describe(session));
    if (isNew && usual.length < 4) usual.push(session);
  }

  return (
    <>
      <section className="card half">
        <h3>Log a session</h3>
        <form className="form" onSubmit={handleAdd}>
          <label className="medium">
            Date
            <input type="date" value={date ?? today} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label className="medium">
            Type
            <select value={type} onChange={(e) => setType(e.target.value)}>
              {Object.entries(TYPES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>
          <label>
            Minutes
            <input
              type="number" min="1" max="600" required
              value={minutes} onChange={(e) => setMinutes(e.target.value)}
            />
          </label>
          <label>
            Goals
            <input
              type="number" min="0" max="100" required
              value={goals} onChange={(e) => setGoals(e.target.value)}
            />
          </label>
          <label>
            Assists
            <input
              type="number" min="0" max="100" required
              value={assists} onChange={(e) => setAssists(e.target.value)}
            />
          </label>
          <label className="wide">
            Notes, optional
            <input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <button type="submit" className="button main" disabled={saving}>Log</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
        {usual.length > 0 && (
          <div className="quick push-down">
            <h4>Log again</h4>
            <div className="chips">
              {usual.map(({ id, type, minutes }) => (
                <button key={id} type="button" className="chip" disabled={saving} onClick={() => addItem({ date: today, type, minutes })}>
                  {describe({ type, minutes })}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <Calories sessions={items} now={now} />

      <WeekCard
        className="card full"
        title="Minutes played, last 7 days"
        now={now}
        getValue={(day) => getTotal(items, "minutes", day)}
        format={formatMinutes}
      />

      <section className="card full">
        <h3>Your sessions</h3>
        {loading && <p className="dim">Loading...</p>}
        {!loading && items.length === 0 && <p className="dim">No football yet. Log your first session above.</p>}
        <LongList items={items}>
          {(item) => (
            <li key={item.id} className="row">
              <span>
                {TYPES[item.type] ?? item.type}
                <small>{formatDate(item.date)}{item.notes && `. ${item.notes}`}</small>
              </span>
              <span className="dim">{sayGoals(item)}</span>
              <b>{formatMinutes(item.minutes)}</b>
              <RemoveButton name={describe(item)} onClick={() => removeItem(item, describe(item))} />
            </li>
          )}
        </LongList>
      </section>
    </>
  );
}

// The backend works out the calories. It needs your weight for that, so you can change it here
function Calories({ sessions, now }) {
  const { items: settings, error, send } = useLog(`${API}/settings`);
  const weight = settings.weight_kg ?? "";
  const week = getLastDays(7, getDay(now));
  const total = sessions
    .filter((session) => week.includes(session.date))
    .reduce((sum, session) => sum + (session.calories_burned ?? 0), 0);

  async function handleWeight(event) {
    if (!event.target.reportValidity()) return; // the browser says what is wrong
    const newWeight = event.target.value === "" ? null : Number(event.target.value);
    if (newWeight === (settings.weight_kg ?? null)) return;
    const saved = await send("PATCH", "", { weight_kg: newWeight });
    if (saved) reload(API_URL); // the calories of every session change too
  }

  return (
    <section className="card half">
      <h3>Calories burned, last 7 days</h3>
      {weight === ""
        ? <p>Fill in your weight to see an estimate.</p>
        : <p className="number">{total.toLocaleString("en-IN")}<small> calories</small></p>}
      {weight !== "" && (
        <ul className="rows">
          {sessions.slice(0, 3).map((session) => (
            <li key={session.id} className="row">
              <span>
                {TYPES[session.type] ?? session.type}
                <small>{formatDate(session.date)}, {formatMinutes(session.minutes)}</small>
              </span>
              <b>about {session.calories_burned?.toLocaleString("en-IN")} cal</b>
            </li>
          ))}
        </ul>
      )}
      <label className="weight push-down">
        Your weight
        <input
          key={weight} // fill in the box again when the saved weight changes
          type="number" min="30" max="200" step="any" defaultValue={weight}
          onBlur={handleWeight}
          onKeyDown={(event) => event.key === "Enter" && event.target.blur()}
        />
        kg
      </label>
      <p className="dim small">A rough estimate from your weight and minutes.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

export default Football;
