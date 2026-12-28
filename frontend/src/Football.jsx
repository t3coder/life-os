import { useState } from "react";
import { formatDate, getToday, useLog } from "./useLog.js";
import "./Log.css";

const API_URL = "http://127.0.0.1:8001/football";

function Football() {
  const { items, loading, saving, error, addItem, deleteItem } = useLog(API_URL);

  // What is typed in the form
  const [date, setDate] = useState(getToday);
  const [type, setType] = useState("training");
  const [minutes, setMinutes] = useState("");
  const [goals, setGoals] = useState("0");
  const [assists, setAssists] = useState("0");
  const [notes, setNotes] = useState("");

  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    const saved = await addItem({
      date: date,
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

  return (
    <section className="log">
      <h2>Football</h2>

      <form className="log-form" onSubmit={handleAdd}>
        <label className="log-medium">
          Date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label className="log-medium">
          Type
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="training">Training</option>
            <option value="match">Match</option>
            <option value="other">Other</option>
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
        <label className="log-wide">
          Notes
          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <button type="submit" disabled={saving}>Log</button>
      </form>

      {error && <p className="log-error" role="alert">{error}</p>}
      {loading && <p>Loading...</p>}
      {!loading && !error && items.length === 0 && <p>No football yet. Log your first session above.</p>}

      <ul className="log-list">
        {items.map((item) => (
          <li key={item.id}>
            <div className="log-info">
              <p className="log-title">{item.type}</p>
              <p>{formatDate(item.date)}</p>
              <p>
                {item.minutes} minutes, goals: {item.goals}, assists: {item.assists}
              </p>
              {item.notes && <p>{item.notes}</p>}
            </div>
            <button
              type="button"
              aria-label={`Delete football entry from ${formatDate(item.date)}`}
              onClick={() => deleteItem(item.id)}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default Football;
