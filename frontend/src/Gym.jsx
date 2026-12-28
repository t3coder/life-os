import { useEffect, useState } from "react";
import "./Gym.css";

const API_URL = "http://127.0.0.1:8001/workouts";

// Today's date like "2026-12-28", which is the format a date box needs
function getToday() {
  return new Date().toLocaleDateString("en-CA");
}

// Turns "2026-12-28" into a friendlier date like "Mon 28 Dec 2026"
function formatDate(date) {
  return new Date(date + "T00:00").toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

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

function Gym() {
  const [workouts, setWorkouts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // What is typed in the form
  const [date, setDate] = useState(getToday);
  const [exercise, setExercise] = useState("");
  const [sets, setSets] = useState("");
  const [reps, setReps] = useState("");
  const [weight, setWeight] = useState("");
  const [notes, setNotes] = useState("");

  // GET: load the workouts. The backend sends the newest first
  function loadWorkouts() {
    return fetch(API_URL)
      .then((res) => {
        if (!res.ok) throw new Error("Request failed");
        return res.json();
      })
      .then((data) => {
        setWorkouts(data);
        setError("");
      })
      .catch(() => setError("Could not load workouts. Is the backend running?"))
      .finally(() => setLoading(false));
  }

  // Load the list once, when the page opens
  useEffect(() => {
    loadWorkouts();
  }, []);

  // POST: log a new exercise
  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (!exercise.trim()) return;

    setSaving(true);
    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: date,
          exercise: exercise.trim(),
          sets: Number(sets), // form boxes give text, so turn it into a number
          reps: Number(reps),
          weight_kg: weight === "" ? null : Number(weight),
          notes: notes.trim() || null,
        }),
      });
      if (!res.ok) throw new Error("Request failed");

      // Empty the form, but keep the date so you can log the next exercise
      setExercise("");
      setSets("");
      setReps("");
      setWeight("");
      setNotes("");
      await loadWorkouts();
    } catch {
      setError("Could not save that workout. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  // DELETE: remove a workout
  async function handleDelete(workout) {
    try {
      const res = await fetch(`${API_URL}/${workout.id}`, { method: "DELETE" });
      // 404 means it is already gone, so loading the list again is enough
      if (!res.ok && res.status !== 404) throw new Error("Request failed");
      await loadWorkouts();
    } catch {
      setError("Could not delete that workout. Please try again.");
    }
  }

  return (
    <section className="gym">
      <h2>Gym</h2>

      <form className="gym-form" onSubmit={handleAdd}>
        <label className="gym-wide">
          Exercise
          <input value={exercise} onChange={(e) => setExercise(e.target.value)} required />
        </label>
        <label className="gym-wide">
          Date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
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
        <label className="gym-wide">
          Notes
          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <button type="submit" disabled={saving}>Log</button>
      </form>

      {error && <p className="gym-error" role="alert">{error}</p>}
      {loading && <p>Loading...</p>}
      {!loading && !error && workouts.length === 0 && (
        <p>No workouts yet. Log your first one above.</p>
      )}

      {groupByDate(workouts).map((group) => (
        <div key={group.date} className="gym-day">
          <h3>{formatDate(group.date)}</h3>
          <ul>
            {group.workouts.map((workout) => (
              <li key={workout.id}>
                <div className="gym-info">
                  <p className="gym-exercise">{workout.exercise}</p>
                  <p>
                    {workout.sets} sets of {workout.reps} reps
                    {workout.weight_kg !== null && `, ${workout.weight_kg} kg`}
                  </p>
                  {workout.notes && <p>{workout.notes}</p>}
                </div>
                <button
                  type="button"
                  aria-label={`Delete ${workout.exercise}`}
                  onClick={() => handleDelete(workout)}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

export default Gym;
