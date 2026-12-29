import { useEffect, useEffectEvent, useState } from "react";
import { API } from "./api.js";
import { WeekCard } from "./Charts.jsx";
import { formatDate, getDay, sayDay } from "./dates.js";
import LongList from "./LongList.jsx";
import RemoveButton from "./RemoveButton.jsx";
import SetsLine from "./SetsLine.jsx";
import { getKgLifted, getSets } from "./summary.js";
import { showToast } from "./toast.js";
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

// The lines for one day. The sets of one exercise go on one line, in the order you did them
function getLines(workouts) {
  const lines = [];
  for (const workout of workouts) {
    if (!workout.isSet) {
      lines.push({ workout, exercise: workout.exercise, text: describe(workout) });
      continue;
    }
    const line = lines.find((other) => !other.workout && other.exercise === workout.exercise);
    if (line) line.sets.unshift(workout.set); // the list is newest first
    else lines.push({ exercise: workout.exercise, sets: [workout.set] });
  }
  // After an Undo the order they were saved in is not the order you did them in
  for (const line of lines) line.sets?.sort((a, b) => a.set_number - b.set_number);
  return lines;
}

function Gym({ now, lists }) {
  const all = lists.workouts; // the workouts below, together with the sets from Workout.jsx
  const { items: workouts, loading, saving, error, addItem, removeItem } = useLog(`${API}/workouts`);
  const {
    items: recentSets, older, about, showAll, error: setsError, send: sendSet, removeItem: removeSet,
  } = useLog(`${API}/workout-sets`);
  const today = getDay(now);

  // What is typed in the form
  const [date, setDate] = useState(null); // null means today
  const [exercise, setExercise] = useState("");
  const [sets, setSets] = useState("");
  const [reps, setReps] = useState("");
  const [weight, setWeight] = useState("");
  const [notes, setNotes] = useState("");

  // The last time you did the exercise that is typed now. The list is newest first
  const lastTime = workouts.find((w) => w.exercise.toLowerCase() === exercise.trim().toLowerCase());

  const days = groupByDate(all);
  const lastDay = days[0];

  // How many older days there are. A day can be in both lists, and then it counts once
  const shownDays = new Set(days.map(({ date }) => date));
  const olderDays = (about.older_days ?? []).filter((day) => !shownDays.has(day)).length;

  // The page shows 3 days, so all the sets of those days have to be here
  const needsOlder = older > 0 && new Set(recentSets.map((set) => set.workout_date)).size < 3;
  const loadOlder = useEffectEvent(() => showAll());
  useEffect(() => {
    if (needsOlder) loadOlder();
  }, [needsOlder]);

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

  // Removes every set of one exercise on one day. The last one goes first, so the others keep their number
  async function removeAllSets(name, sets) {
    const removed = [];
    for (const set of sets.toReversed()) {
      if (!(await sendSet("DELETE", `/${set.id}`))) break;
      removed.unshift(set);
    }
    if (removed.length === 0) return;
    showToast(`Removed ${name}, ${removed.length} sets`, async () => {
      for (const set of removed) await sendSet("POST", "", set); // one by one, so they come back in the same order
    });
  }

  return (
    <>
      <Workout today={today} oldWorkouts={workouts} names={lists.exercises} />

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
              {lists.exercises.map((name) => <option key={name} value={name} />)}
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
        {setsError && <p className="error" role="alert">{setsError}</p>}
        {loading && <p className="dim">Loading...</p>}
        {!loading && all.length === 0 && <p className="dim">No workouts yet. Log your first one above.</p>}
        <LongList items={days} first={3} older={olderDays} onShowAll={showAll}>
          {(group) => (
            <li key={group.date} className="day">
              <h4>{formatDate(group.date)}</h4>
              <ul className="rows">
                {getLines(group.workouts).map(({ workout, exercise: name, text, sets: done }) => (workout ? (
                  <li key={workout.id} className="row">
                    <span>
                      {name}
                      {workout.notes && <small>{workout.notes}</small>}
                    </span>
                    <b>{text}</b>
                    <RemoveButton name={name} onClick={() => removeItem(workout, name)} />
                  </li>
                ) : (
                  <SetsLine
                    key={name}
                    name={name}
                    sets={done}
                    onRemove={(set) => removeSet(set, `${name}, set ${set.set_number}`)}
                    onRemoveAll={() => removeAllSets(name, done)}
                  />
                )))}
              </ul>
            </li>
          )}
        </LongList>
      </section>
    </>
  );
}

export default Gym;
