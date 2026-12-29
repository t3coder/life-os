import { useState } from "react";
import { API } from "./api.js";
import { WeekCard } from "./Charts.jsx";
import { formatDate, getDay, sayDay } from "./dates.js";
import { describeSet, getExerciseNames } from "./gymSets.js";
import LongList from "./LongList.jsx";
import RemoveButton from "./RemoveButton.jsx";
import { getKgLifted, getSets } from "./summary.js";
import { useLog } from "./useLog.js";
import Workout from "./Workout.jsx";

// Puts workouts with the same date together:
// [{ date: "2026-12-28", workouts: [...] }, { date: "2026-12-26", workouts: [...] }]
function groupByDate(workouts) {
  const groups = [];
  for (const workout of workouts) {
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.date === workout.date) {
      lastGroup.workouts.push(workout); // same day as the one before
    } else {
      groups.push({ date: workout.date, workouts: [workout] }); // a new day
    }
  }
  return groups;
}

// "4 x 8, 60 kg"
function describe(workout) {
  const weight = workout.weight_kg !== null ? `, ${workout.weight_kg} kg` : "";
  return `${workout.sets} x ${workout.reps}${weight}`;
}

// The lines for one day. The sets of one exercise go on one line: "10 x 20kg, 8 x 20kg"
function getLines(workouts) {
  const lines = [];
  for (const workout of workouts) {
    if (!workout.isSet) {
      lines.push({ workout, exercise: workout.exercise, text: describe(workout) });
      continue;
    }
    const line = lines.find((other) => !other.workout && other.exercise === workout.exercise);
    if (line) line.text = `${describeSet(workout)}, ${line.text}`; // the list is newest first
    else lines.push({ exercise: workout.exercise, text: describeSet(workout) });
  }
  return lines;
}

function Gym({ now, lists }) {
  const all = lists.workouts; // the workouts below, together with the sets from Workout.jsx
  const { items: workouts, loading, saving, error, addItem, removeItem } = useLog(`${API}/workouts`);
  const today = getDay(now);

  // What is typed in the form
  const [date, setDate] = useState(null); // null means today
  const [exercise, setExercise] = useState("");
  const [sets, setSets] = useState("");
  const [reps, setReps] = useState("");
  const [weight, setWeight] = useState("");
  const [notes, setNotes] = useState("");

  // Every exercise you did before, so you can pick it instead of typing it again
  const names = getExerciseNames(all);

  // The last time you did the exercise that is typed now. The list is newest first
  const lastTime = workouts.find((w) => w.exercise.toLowerCase() === exercise.trim().toLowerCase());

  const lastDay = groupByDate(all)[0];

  // POST: log a new exercise
  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (!exercise.trim()) return;

    const saved = await addItem({
      date: date ?? today,
      exercise: exercise.trim(),
      sets: Number(sets), // form boxes give text, so turn it into a number
      reps: Number(reps),
      weight_kg: weight === "" ? null : Number(weight),
      notes: notes.trim() || null,
    });

    // Empty the form, but keep the date so you can log the next exercise
    if (saved) {
      setExercise("");
      setSets("");
      setReps("");
      setWeight("");
      setNotes("");
    }
  }

  return (
    <>
      <Workout today={today} oldWorkouts={workouts} all={all} />

      <section className="card third">
        <h3>{!lastDay || lastDay.date === today ? "Lifted today" : `Lifted ${sayDay(lastDay.date, today).toLowerCase()}`}</h3>
        <p className="number">
          {Math.round(getKgLifted(lastDay?.workouts ?? [])).toLocaleString("en-IN")}<small> kg</small>
        </p>
        <p className="dim small">Sets x reps x weight, all exercises.</p>
      </section>

      <section className="card two-thirds">
        <h3>Log an exercise</h3>
        <form className="form" onSubmit={handleAdd}>
          <label className="wide">
            Exercise
            <input list="exercise-names" value={exercise} onChange={(e) => setExercise(e.target.value)} required />
            <datalist id="exercise-names">
              {names.map((name) => <option key={name} value={name} />)}
            </datalist>
          </label>
          <label className="medium">
            Date
            <input type="date" value={date ?? today} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label>
            Sets
            <input
              type="number" min="1" max="100" required
              value={sets} onChange={(e) => setSets(e.target.value)}
            />
          </label>
          <label>
            Reps
            <input
              type="number" min="1" max="1000" required
              value={reps} onChange={(e) => setReps(e.target.value)}
            />
          </label>
          <label>
            Weight (kg)
            <input
              type="number" min="0" max="1000" step="any"
              value={weight} onChange={(e) => setWeight(e.target.value)}
            />
          </label>
          <label className="wide">
            Notes, optional
            <input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <button type="submit" className="button" disabled={saving}>Log</button>
        </form>
        {lastTime && (
          <p className="small">
            Last time you did {describe(lastTime)} ({sayDay(lastTime.date, today).toLowerCase()}).
          </p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      <WeekCard
        className="card third"
        title="Sets, last 7 days"
        now={now}
        getValue={(day) => getSets(all, day)}
      />

      <section className="card full">
        <h3>Your workouts</h3>
        {loading && <p className="dim">Loading...</p>}
        {!loading && all.length === 0 && <p className="dim">No workouts yet. Log your first one above.</p>}
        <LongList items={groupByDate(all)} first={3}>
          {(group) => (
            <li key={group.date} className="day">
              <h4>{formatDate(group.date)}</h4>
              <ul className="rows">
                {getLines(group.workouts).map(({ workout, exercise: name, text }) => (
                  <li key={workout?.id ?? name} className="row">
                    <span>
                      {name}
                      {workout?.notes && <small>{workout.notes}</small>}
                      {!workout && <small>{text}</small>}
                    </span>
                    {workout && <b>{text}</b>}
                    {workout && <RemoveButton name={name} onClick={() => removeItem(workout, name)} />}
                  </li>
                ))}
              </ul>
            </li>
          )}
        </LongList>
      </section>
    </>
  );
}

export default Gym;
