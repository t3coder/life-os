import { useEffect, useEffectEvent, useState } from "react";
import { API } from "./api.js";
import { formatTimer } from "./dates.js";
import { describeSet, getLastSet, getSetsOf } from "./gymSets.js";
import RemoveButton from "./RemoveButton.jsx";
import { useLog } from "./useLog.js";
import { useRestTimer } from "./useRestTimer.js";
import "./Workout.css";

// The workout you are doing now is saved in this browser, so a refresh doesn't stop it
function readWorkout() {
  try {
    return JSON.parse(localStorage.getItem("workout"));
  } catch {
    return null;
  }
}

// Start a workout, pick an exercise, and log it set by set.
// oldWorkouts is the older list, and names is every exercise you ever did
function Workout({ today, oldWorkouts, names }) {
  const {
    items: recentSets, older, about, showAll, loading, saving, error, addItem, removeItem,
  } = useLog(`${API}/workout-sets`);
  // The sets of the last weeks, and what you did the last time before that
  const sets = [...recentSets, ...(about.last_sets ?? [])];
  const rest = useRestTimer();

  // { day, exercise } while you train, and null when you don't. exercise is null until you pick one
  const [workout, setWorkout] = useState(readWorkout);
  useEffect(() => localStorage.setItem("workout", JSON.stringify(workout)), [workout]);

  // Is this a workout from long ago that you never finished? Then its sets are in the older ones
  const needsOlder = Boolean(workout) && older > 0 && workout.day < recentSets.at(-1).workout_date;
  const loadOlder = useEffectEvent(() => showAll());
  useEffect(() => {
    if (needsOlder) loadOlder();
  }, [needsOlder]);

  // What is typed in the forms
  const [newExercise, setNewExercise] = useState("");
  const [reps, setReps] = useState("");
  const [weight, setWeight] = useState("");

  if (!workout) {
    return (
      <section className="card two-thirds">
        <h3>Workout</h3>
        <p>Log every set, with a rest timer and what you did last time.</p>
        <div className="buttons">
          <button
            type="button"
            className="button main"
            onClick={() => {
              rest.askPermission();
              setWorkout({ day: today, exercise: null });
            }}
          >
            Start workout
          </button>
        </div>
      </section>
    );
  }

  const { day, exercise } = workout;
  const done = exercise ? getSetsOf(sets, exercise, day) : [];
  const nextNumber = done.length + 1;
  const sayLast = (setNumber) => {
    const last = getLastSet(exercise, setNumber, day, sets, oldWorkouts);
    return last ? `Last: ${describeSet(last)}` : "Last: nothing yet";
  };

  // Opens an exercise, and fills in the numbers from today or from last time
  function pick(name) {
    const known = names.find((other) => other.toLowerCase() === name.toLowerCase()) ?? name;
    const example = getSetsOf(sets, known, day).at(-1) ?? getLastSet(known, 1, day, sets, oldWorkouts);
    setReps(String(example?.reps ?? ""));
    setWeight(String(example?.weight_kg ?? ""));
    setNewExercise("");
    setWorkout({ day, exercise: known });
  }

  function handleNewExercise(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (newExercise.trim()) pick(newExercise.trim());
  }

  // POST: log one set. The numbers stay in the boxes, because the next set is often the same
  async function handleLog(event) {
    event.preventDefault();
    const saved = await addItem({
      workout_date: day,
      exercise,
      reps: Number(reps), // form boxes give text, so turn it into a number
      weight_kg: weight === "" ? null : Number(weight),
    });
    if (saved) rest.start(`Time for ${exercise}, set ${saved.set_number + 1}`);
  }

  function finish() {
    rest.stop();
    setWorkout(null);
  }

  return (
    <section className="card two-thirds">
      <div className="card-head">
        <h3>{exercise ?? "Pick an exercise"}</h3>
        <button type="button" className="quiet-button" onClick={finish}>Finish workout</button>
      </div>

      {!exercise && (
        <>
          {names.length > 0 && (
            <div className="chips">
              {names.slice(0, 12).map((name) => {
                const count = getSetsOf(sets, name, day).length;
                return (
                  <button key={name} type="button" className="chip" onClick={() => pick(name)}>
                    {name}{count > 0 && ` (${count} done)`}
                  </button>
                );
              })}
            </div>
          )}
          <form className="one-line" onSubmit={handleNewExercise}>
            <input
              aria-label="Another exercise"
              placeholder={names.length > 0 ? "Or type another exercise" : "Type an exercise, like Squat"}
              maxLength="80"
              value={newExercise}
              onChange={(e) => setNewExercise(e.target.value)}
            />
            <button type="submit" className="button main">Pick</button>
          </form>
        </>
      )}

      {exercise && (
        <>
          <ul className="rows">
            {done.map((set) => (
              <li key={set.id} className="row">
                <span>Set {set.set_number}<small>{sayLast(set.set_number)}</small></span>
                <b>{describeSet(set)}</b>
                <RemoveButton
                  name={`${exercise}, set ${set.set_number}`}
                  onClick={() => removeItem(set, `${exercise}, set ${set.set_number}`)}
                />
              </li>
            ))}
          </ul>

          <p className="next-set">
            <span>Set {nextNumber}</span>
            <span className="dim">{sayLast(nextNumber)}</span>
          </p>
          <form className="form" onSubmit={handleLog}>
            <label>
              Reps
              <input
                type="number" inputMode="numeric" min="1" max="1000" required
                value={reps} onChange={(e) => setReps(e.target.value)}
              />
            </label>
            <label>
              Weight (kg)
              <input
                type="number" inputMode="decimal" min="0" max="1000" step="any"
                value={weight} onChange={(e) => setWeight(e.target.value)}
              />
            </label>
            <button type="submit" className="button main" disabled={saving || loading}>Log set {nextNumber}</button>
          </form>
          <button type="button" className="chip more" onClick={() => setWorkout({ day, exercise: null })}>
            Other exercise
          </button>
        </>
      )}

      <div className="rest">
        {rest.secondsLeft === null
          ? <p role="status">{rest.isOver ? "Rest is over. Next set!" : `Rest after each set: ${formatTimer(rest.length)}`}</p>
          : <p className="rest-clock" role="timer" aria-label="Rest left">{formatTimer(rest.secondsLeft)}</p>}
        <button type="button" className="chip" aria-label="15 seconds less rest" onClick={() => rest.change(-15)}>-15 s</button>
        <button type="button" className="chip" aria-label="15 seconds more rest" onClick={() => rest.change(15)}>+15 s</button>
        {rest.secondsLeft !== null && <button type="button" className="chip" onClick={rest.stop}>Skip</button>}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

export default Workout;
