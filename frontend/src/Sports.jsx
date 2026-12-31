import { useState } from "react";
import { API } from "./api.js";
import { WeekCard } from "./Charts.jsx";
import { formatDate, formatMinutes, getDay, getLastDays } from "./dates.js";
import LongList from "./LongList.jsx";
import NumberBox from "./NumberBox.jsx";
import RemoveButton from "./RemoveButton.jsx";
import SportIcon from "./SportIcon.jsx";
import { FOOTBALL, getTotal, saySession } from "./summary.js";
import { useBody } from "./useBody.js";
import { useLog } from "./useLog.js";

const API_URL = `${API}/football`; // the sessions of every sport. The address is from when there was only football
const TYPES = { training: "Training", match: "Match", other: "Other" }; // only for football
const EFFORTS = { light: "Light", medium: "Medium", hard: "Hard" };

// "Football match, 1h 30m" or "Badminton, 40m"
const describe = (session) => `${saySession(session)}, ${formatMinutes(session.minutes)}`;

// "2 goals, 1 assist", or nothing if there were none
function sayGoals({ goals, assists }) {
  const parts = [];
  if (goals > 0) parts.push(goals === 1 ? "1 goal" : `${goals} goals`);
  if (assists > 0) parts.push(assists === 1 ? "1 assist" : `${assists} assists`);
  return parts.join(", ");
}

// pickedSport is the name of the sport that you want to see, and null means all of them
function Sports({ now, pickedSport, onPickSport }) {
  const sports = useLog(`${API}/sports`);
  const { items, loading, saving, error, addItem, removeItem } = useLog(API_URL);

  // If the picked sport is gone, show all of them again
  const sport = sports.items.find((item) => item.name === pickedSport) ?? null;
  const shown = sport ? items.filter((session) => session.sport === sport.name) : items;
  const chartTitle = `${sport ? `${sport.name}, minutes` : "Minutes played"}, last 7 days`;

  return (
    <>
      <MySports sports={sports} picked={sport} onPick={onPickSport} />

      {/* A new key empties the form, and picks the sport that you just tapped */}
      <LogSession
        key={sport?.name ?? "all"}
        sports={sports.items}
        first={sport?.name ?? items[0]?.sport ?? FOOTBALL}
        sessions={shown}
        today={getDay(now)}
        saving={saving}
        error={error}
        addItem={addItem}
      />

      <Calories sessions={shown} now={now} />

      <WeekCard
        className="card full"
        title={chartTitle}
        now={now}
        getValue={(day) => getTotal(shown, "minutes", day)}
        format={formatMinutes}
      />

      <section className="card full">
        <h3>{sport ? `Your ${sport.name} sessions` : "Your sessions"}</h3>
        {loading && <p className="dim">Loading...</p>}
        {!loading && shown.length === 0 && (
          <p className="dim">{sport ? `No ${sport.name} yet.` : "No sport yet."} Log your first session above.</p>
        )}
        <LongList items={shown}>
          {(item) => (
            <li key={item.id} className="row">
              <SportIcon name={item.sport} />
              <span>
                {saySession(item)}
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

// A chip for each sport. Tap one to see only that sport
function MySports({ sports, picked, onPick }) {
  const { items, saving, error, addItem, removeItem } = sports;
  const [isAdding, setIsAdding] = useState(false);

  // What is typed in the form
  const [name, setName] = useState("");
  const [effort, setEffort] = useState("medium");
  const [hasGoals, setHasGoals] = useState(false);

  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (!name.trim()) return;
    const saved = await addItem({ name: name.trim(), effort, has_goals: hasGoals });
    if (!saved) return; // the message is on the page now
    setName("");
    setEffort("medium");
    setHasGoals(false);
    setIsAdding(false);
    onPick(saved.name);
  }

  return (
    <section className="card full">
      <h3>My sports</h3>
      <div className="chips">
        <button type="button" className="chip" aria-pressed={picked === null} onClick={() => onPick(null)}>All</button>
        {items.map((sport) => (
          <button
            key={sport.id} type="button" className="chip"
            aria-pressed={sport === picked} onClick={() => onPick(sport.name)}
          >
            <SportIcon name={sport.name} /> {sport.name}
          </button>
        ))}
        <button type="button" className="quiet-button" aria-expanded={isAdding} onClick={() => setIsAdding(!isAdding)}>
          {isAdding ? "Cancel" : "Add a sport"}
        </button>
      </div>

      {isAdding && (
        <form className="form" onSubmit={handleAdd}>
          <label className="wide">
            Name
            <input value={name} maxLength="24" onChange={(e) => setName(e.target.value)} required autoFocus />
          </label>
          <label className="medium">
            Effort
            <select value={effort} onChange={(e) => setEffort(e.target.value)}>
              {Object.entries(EFFORTS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
          <label className="medium">
            Goals and assists
            <select value={hasGoals ? "yes" : "no"} onChange={(e) => setHasGoals(e.target.value === "yes")}>
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </select>
          </label>
          <button type="submit" className="button" disabled={saving}>Add</button>
        </form>
      )}

      {picked && picked.name !== FOOTBALL && (
        <p className="dim small">
          {EFFORTS[picked.effort]} effort.{" "}
          <button type="button" className="link" disabled={saving} onClick={() => removeItem(picked, picked.name)}>
            Remove {picked.name}
          </button>
        </p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function LogSession({ sports, first, sessions, today, saving, error, addItem }) {
  // What is typed in the form
  const [chosen, setChosen] = useState(null); // null means the first choice
  const [date, setDate] = useState(null); // null means today
  const [type, setType] = useState("training");
  const [minutes, setMinutes] = useState("");
  const [goals, setGoals] = useState("0");
  const [assists, setAssists] = useState("0");
  const [notes, setNotes] = useState("");

  const sport = chosen ?? first;
  const isFootball = sport === FOOTBALL;
  const hasGoals = sports.some((item) => item.name === sport && item.has_goals);

  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    const saved = await addItem({
      sport,
      date: date ?? today,
      type: isFootball ? type : "other",
      minutes: Number(minutes), // form boxes give text, so turn it into a number
      goals: hasGoals ? Number(goals) : 0,
      assists: hasGoals ? Number(assists) : 0,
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
  for (const session of sessions) {
    const isNew = !usual.some((other) => describe(other) === describe(session));
    if (isNew && usual.length < 4) usual.push(session);
  }

  return (
    <section className="card half">
      <h3>Log a session</h3>
      <form className="form" onSubmit={handleAdd}>
        <label className="medium">
          Sport
          <select value={sport} onChange={(e) => setChosen(e.target.value)}>
            {sports.map(({ id, name }) => <option key={id} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="medium">
          Date
          <input type="date" value={date ?? today} onChange={(e) => setDate(e.target.value)} required />
        </label>
        {isFootball && (
          <label className="medium">
            Type
            <select value={type} onChange={(e) => setType(e.target.value)}>
              {Object.entries(TYPES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>
        )}
        <label>
          Minutes
          <input
            type="number" min="1" max="600" required
            value={minutes} onChange={(e) => setMinutes(e.target.value)}
          />
        </label>
        {hasGoals && (
          <>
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
          </>
        )}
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
            {usual.map(({ id, sport, type, minutes }) => (
              <button
                key={id} type="button" className="chip" disabled={saving}
                onClick={() => addItem({ sport, date: today, type, minutes })}
              >
                {describe({ sport, type, minutes })}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

// The backend works out the calories. It needs your weight for that, so you can change it here too
function Calories({ sessions, now }) {
  const { body, error, saveBody } = useBody();
  const weight = body.weight_kg ?? "";
  const week = getLastDays(7, getDay(now));
  const total = sessions
    .filter((session) => week.includes(session.date))
    .reduce((sum, session) => sum + (session.calories_burned ?? 0), 0);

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
                {saySession(session)}
                <small>{formatDate(session.date)}, {formatMinutes(session.minutes)}</small>
              </span>
              <b>about {session.calories_burned?.toLocaleString("en-IN")} cal</b>
            </li>
          ))}
        </ul>
      )}
      <label className="weight push-down">
        Your weight
        <NumberBox value={body.weight_kg} onSave={(weight_kg) => saveBody({ weight_kg })} min="30" max="200" step="any" />
        kg
      </label>
      <p className="dim small">A rough estimate from your weight, the minutes and how hard the sport is.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

export default Sports;
