import { useState } from "react";
import { formatDate, getToday, useLog } from "./useLog.js";
import "./Log.css";

const API_URL = "http://127.0.0.1:8001/sleep";

// Turns 7.5 into "7 h 30 min"
function formatHours(hours) {
  const totalMinutes = Math.round(hours * 60);
  return `${Math.floor(totalMinutes / 60)} h ${totalMinutes % 60} min`;
}

function Sleep() {
  const { items, loading, saving, error, addItem, deleteItem } = useLog(API_URL);

  // What is typed in the form
  const [date, setDate] = useState(getToday);
  const [bedTime, setBedTime] = useState("");
  const [wakeTime, setWakeTime] = useState("");
  const [quality, setQuality] = useState("3");
  const [notes, setNotes] = useState("");

  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    // "hours" isn't sent, because the backend works it out from the two times
    const saved = await addItem({
      date: date,
      bed_time: bedTime,
      wake_time: wakeTime,
      quality: Number(quality), // form boxes give text, so turn it into a number
      notes: notes.trim() || null,
    });

    // Only empty the form if it was saved
    if (saved) {
      setBedTime("");
      setWakeTime("");
      setQuality("3");
      setNotes("");
    }
  }

  return (
    <section className="log">
      <h2>Sleep</h2>

      <form className="log-form" onSubmit={handleAdd}>
        <label className="log-medium">
          Date you woke up
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label className="log-medium">
          Bed time
          <input type="time" value={bedTime} onChange={(e) => setBedTime(e.target.value)} required />
        </label>
        <label className="log-medium">
          Wake time
          <input type="time" value={wakeTime} onChange={(e) => setWakeTime(e.target.value)} required />
        </label>
        <label className="log-medium">
          Quality
          <select value={quality} onChange={(e) => setQuality(e.target.value)}>
            <option value="1">1 - Bad</option>
            <option value="2">2 - Poor</option>
            <option value="3">3 - Okay</option>
            <option value="4">4 - Good</option>
            <option value="5">5 - Great</option>
          </select>
        </label>
        <label className="log-wide">
          Notes
          <input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <button type="submit" disabled={saving}>Log</button>
      </form>

      {error && <p className="log-error" role="alert">{error}</p>}
      {loading && <p>Loading...</p>}
      {!loading && !error && items.length === 0 && <p>No sleep logged yet. Add your first night above.</p>}

      <ul className="log-list">
        {items.map((item) => (
          <li key={item.id}>
            <div className="log-info">
              <p className="log-title">{formatHours(item.hours)}</p>
              <p>{formatDate(item.date)}</p>
              <p>
                {/* slice(0, 5) turns "23:30:00" into "23:30" */}
                {item.bed_time.slice(0, 5)} to {item.wake_time.slice(0, 5)}, quality: {item.quality} out of 5
              </p>
              {item.notes && <p>{item.notes}</p>}
            </div>
            <button
              type="button"
              aria-label={`Delete sleep entry from ${formatDate(item.date)}`}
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

export default Sleep;
