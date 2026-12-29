import { useState } from "react";
import { API } from "./api.js";
import { formatDate, formatMinutes, formatTime, formatWeekday, getDay, getLastDays } from "./dates.js";
import LongList from "./LongList.jsx";
import RemoveButton from "./RemoveButton.jsx";
import { useLog } from "./useLog.js";
import { useTargets } from "./useTargets.js";
import "./charts.css";

const QUALITY = ["Bad", "Poor", "Okay", "Good", "Great"]; // 1 to 5

function Sleep({ now }) {
  const { items, older, showAll, loading, saving, error, addItem, removeItem } = useLog(`${API}/sleep`);
  const today = getDay(now);

  // What is typed in the form
  const [date, setDate] = useState(null); // null means today
  const [bedTime, setBedTime] = useState("");
  const [wakeTime, setWakeTime] = useState("");
  const [quality, setQuality] = useState("3");
  const [notes, setNotes] = useState("");

  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    // "hours" isn't sent, because the backend works it out from the two times
    const saved = await addItem({
      date: date ?? today,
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
    <>
      <NightsCard nights={items} now={now} />
      <Average nights={items} now={now} />

      <section className="card full">
        <h3>Log a night</h3>
        <form className="form" onSubmit={handleAdd}>
          <label className="medium">
            Date you woke up
            <input type="date" value={date ?? today} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label className="medium">
            To bed
            <input type="time" value={bedTime} onChange={(e) => setBedTime(e.target.value)} required />
          </label>
          <label className="medium">
            Woke up
            <input type="time" value={wakeTime} onChange={(e) => setWakeTime(e.target.value)} required />
          </label>
          <label className="medium">
            How it felt
            <select value={quality} onChange={(e) => setQuality(e.target.value)}>
              {QUALITY.map((word, i) => <option key={word} value={i + 1}>{i + 1} - {word}</option>)}
            </select>
          </label>
          <label className="wide">
            Notes, optional
            <input value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <button type="submit" className="button main" disabled={saving}>Log</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      <section className="card full">
        <h3>Your nights</h3>
        {loading && <p className="dim">Loading...</p>}
        {!loading && items.length === 0 && <p className="dim">No sleep logged yet. Add your first night above.</p>}
        <LongList items={items} older={older} onShowAll={showAll}>
          {(item) => (
            <li key={item.id} className="row">
              <span>
                {formatDate(item.date)}
                <small>
                  {formatTime(item.bed_time)} to {formatTime(item.wake_time)}
                  {item.notes && `. ${item.notes}`}
                </small>
              </span>
              <span className="dim">{QUALITY[item.quality - 1]}</span>
              <b>{formatMinutes(item.hours * 60)}</b>
              <RemoveButton name={formatDate(item.date)} onClick={() => removeItem(item, formatDate(item.date))} />
            </li>
          )}
        </LongList>
      </section>
    </>
  );
}

// "23:30:00" to hours: 23.5
function toHours(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours + minutes / 60;
}

// The last 7 nights as lines, from going to bed to waking up
export function NightsCard({ nights, now, className = "card two-thirds" }) {
  const days = getLastDays(7, getDay(now));

  // 0 is midnight. Going to bed before midnight gives a number below 0, so 11 pm is -1
  const lines = days.map((day) => {
    const night = nights.find((n) => n.date === day);
    if (!night) return { day, night: null };
    const woke = toHours(night.wake_time);
    return { day, night, start: woke - night.hours, end: woke };
  });

  // The scale fits all the nights, and is never smaller than midnight to 8 am
  const logged = lines.filter((line) => line.night);
  const first = Math.floor(Math.min(0, ...logged.map((line) => line.start)));
  const last = Math.ceil(Math.max(8, ...logged.map((line) => line.end)));
  const place = (hour) => `${((hour - first) / (last - first)) * 100}%`;
  const marks = [first, Math.round((first + last) / 2), last];
  const sayHour = (hour) => formatTime(`${(hour + 24) % 24}:00`).replace(":00", "");

  return (
    <section className={className}>
      <h3>Last 7 nights</h3>
      <div className="nights">
        {lines.map(({ day, night, start, end }) => (
          <div key={day} className="night">
            <span>{formatWeekday(day)}</span>
            <div>{night && <i style={{ left: place(start), right: `calc(100% - ${place(end)})` }} />}</div>
            <b>{night ? formatMinutes(night.hours * 60) : <span className="dim">Not logged</span>}</b>
          </div>
        ))}
        <div className="nights-scale" aria-hidden="true">
          {marks.map((hour) => <span key={hour} style={{ left: place(hour) }}>{sayHour(hour)}</span>)}
        </div>
      </div>
    </section>
  );
}

function Average({ nights, now }) {
  const { targets } = useTargets();
  const days = getLastDays(7, getDay(now));
  const week = nights.filter((night) => days.includes(night.date));
  const average = week.reduce((sum, night) => sum + night.hours, 0) / week.length;
  const short = targets.sleep_hours - average;

  return (
    <section className="card third">
      <h3>Average, last 7 nights</h3>
      {week.length === 0
        ? <p>Log a night to see your average.</p>
        : <p className="number">{formatMinutes(average * 60)}</p>}
      {week.length > 0 && targets.sleep_hours && (
        <p>{short > 0.05 ? `${formatMinutes(short * 60)} under your target of ${formatMinutes(targets.sleep_hours * 60)}.` : "You're on target."}</p>
      )}
    </section>
  );
}

export default Sleep;
