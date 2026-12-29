import { useState } from "react";
import { API } from "./api.js";
import { daysUntil, formatShort, getDay } from "./dates.js";
import LongList from "./LongList.jsx";
import RemoveButton from "./RemoveButton.jsx";
import { sayDueDay } from "./summary.js";
import { useLog } from "./useLog.js";

function Assignments({ now, subjects }) {
  const { items, loading, saving, error, addItem, updateItem, removeItem } = useLog(`${API}/assignments`);
  const today = getDay(now);

  // What is typed in the form
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [dueDate, setDueDate] = useState("");

  // The ones you ticked just now. They keep their place until you open the app again. Otherwise the
  // next assignment would slide under your mouse, and a second click would tick the wrong one
  const [justTicked, setJustTicked] = useState([]);

  // The backend sorts by due date. Here the ones you finished earlier move to the end
  const isOld = (a) => a.done && !justTicked.includes(a.id);
  const sorted = [...items.filter((a) => !isOld(a)), ...items.filter(isOld)];

  // PATCH: tick or untick one
  function handleTick(event, assignment) {
    event.stopPropagation(); // the click is only for this button, not for anything behind it
    setJustTicked((ids) => [...ids, assignment.id]);
    updateItem(assignment.id, { done: !assignment.done });
  }

  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (!title.trim()) return;

    const saved = await addItem({
      title: title.trim(),
      subject: subject || null,
      due_date: dueDate || null,
    });

    // Only empty the form if it was saved
    if (saved) {
      setTitle("");
      setSubject("");
      setDueDate("");
    }
  }

  // The small line under the title, like "CN, due tomorrow, 29 Dec"
  function describe(assignment) {
    const parts = [assignment.subject || "No subject"];
    if (assignment.due_date) {
      if (!assignment.done) parts.push(sayDueDay(assignment.due_date, today));
      parts.push(formatShort(assignment.due_date));
    }
    return parts.join(", ");
  }

  return (
    <section className="card half">
      <h3>Assignments</h3>
      <LongList items={sorted} first={6}>
        {(assignment) => {
          const isLate = !assignment.done && assignment.due_date && daysUntil(assignment.due_date, today) < 0;
          return (
            <li key={assignment.id} className="row">
              <button
                type="button"
                className="tick"
                aria-pressed={Boolean(assignment.done)}
                onClick={(event) => handleTick(event, assignment)}
              >
                <span>
                  {assignment.title}
                  <small className={isLate ? "late" : undefined}>{describe(assignment)}</small>
                </span>
              </button>
              <RemoveButton name={assignment.title} onClick={() => removeItem(assignment, assignment.title)} />
            </li>
          );
        }}
      </LongList>
      {loading && <p className="dim">Loading...</p>}
      {!loading && items.length === 0 && <p className="dim">No assignments yet. Add your first one here.</p>}

      <form className="form push-down" onSubmit={handleAdd}>
        <label className="whole-line">
          New assignment
          <input value={title} onChange={(e) => setTitle(e.target.value)} required />
        </label>
        <label className="medium">
          Subject
          <select value={subject} onChange={(e) => setSubject(e.target.value)}>
            <option value="">No subject</option>
            {subjects.map(({ id, name }) => <option key={id} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="medium">
          Due date
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </label>
        <button type="submit" className="button" disabled={saving}>Add</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

export default Assignments;
