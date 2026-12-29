import { useState } from "react";
import { API } from "./api.js";
import { daysUntil, formatShort, getDay } from "./dates.js";
import RemoveButton from "./RemoveButton.jsx";
import { useLog } from "./useLog.js";

// Your subjects, each with an exam date if there is one.
// The focus timer, the assignments and the exam countdown all use this list
function Subjects({ now }) {
  const { items, loading, saving, error, addItem, removeItem } = useLog(`${API}/subjects`);
  const today = getDay(now);

  // What is typed in the form
  const [name, setName] = useState("");
  const [examDate, setExamDate] = useState("");

  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (!name.trim()) return;
    const saved = await addItem({ name: name.trim(), exam_date: examDate || null });
    if (saved) {
      setName("");
      setExamDate("");
    }
  }

  return (
    <section className="card half">
      <h3>Subjects and exams</h3>
      <ul className="rows">
        {items.map((subject) => {
          const daysLeft = subject.exam_date ? daysUntil(subject.exam_date, today) : null;
          const isOver = daysLeft !== null && daysLeft < 0;
          return (
            <li key={subject.id} className="row">
              <span>
                {subject.name}
                <small>{subject.exam_date ? `Exam on ${formatShort(subject.exam_date)}` : "No exam date"}</small>
              </span>
              {/* Only a label, not a button. Grey when the exam is over */}
              <b className={isOver ? "over" : undefined}>{daysLeft !== null && sayDaysLeft(daysLeft)}</b>
              <RemoveButton name={subject.name} onClick={() => removeItem(subject, subject.name)} />
            </li>
          );
        })}
      </ul>
      {loading && <p className="dim">Loading...</p>}
      {!loading && items.length === 0 && <p className="dim">No subjects yet. Add your first one here.</p>}

      <form className="form push-down" onSubmit={handleAdd}>
        <label className="medium">
          New subject
          <input value={name} maxLength="24" onChange={(e) => setName(e.target.value)} required />
        </label>
        <label className="medium">
          Exam date, optional
          <input type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} />
        </label>
        <button type="submit" className="button" disabled={saving}>Add</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function sayDaysLeft(days) {
  if (days < 0) return "Exam over";
  if (days === 0) return "Today";
  return days === 1 ? "1 day" : `${days} days`;
}

export default Subjects;
