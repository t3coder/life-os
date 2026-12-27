import { useEffect, useState } from "react";
import "./Assignments.css";

const API_URL = "http://127.0.0.1:8001/assignments";

// Turns "2026-12-28" into a friendlier date like "28 Dec 2026"
function formatDate(dueDate) {
  if (!dueDate) return "No due date";
  return new Date(dueDate + "T00:00").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function Assignments() {
  // The list from the backend
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // What is typed in the form
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [dueDate, setDueDate] = useState("");

  // GET: load the list. The backend already sorts it by due date
  function loadAssignments() {
    return fetch(API_URL)
      .then((res) => {
        if (!res.ok) throw new Error("Request failed");
        return res.json();
      })
      .then((data) => {
        setAssignments(data);
        setError("");
      })
      .catch(() => setError("Could not load assignments. Is the backend running?"))
      .finally(() => setLoading(false));
  }

  // Load the list once, when the page first opens
  useEffect(() => {
    loadAssignments();
  }, []);

  // Send a change to the backend, then load the fresh list.
  // Gives back true if it worked and false if it didn't
  async function sendChange(url, method, body) {
    try {
      const res = await fetch(url, {
        method: method,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw new Error("Request failed");
    } catch {
      setError("Could not save that change. Please try again.");
      return false;
    }
    await loadAssignments();
    return true;
  }

  // POST: add a new assignment
  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (!title.trim()) return;

    const saved = await sendChange(API_URL, "POST", {
      title: title.trim(),
      subject: subject.trim() || null,
      due_date: dueDate || null,
    });

    // Only empty the form if it was saved
    if (saved) {
      setTitle("");
      setSubject("");
      setDueDate("");
    }
  }

  // PATCH: tick or untick "done"
  function handleToggle(assignment) {
    sendChange(`${API_URL}/${assignment.id}`, "PATCH", { done: !assignment.done });
  }

  // DELETE: remove an assignment
  function handleDelete(assignment) {
    sendChange(`${API_URL}/${assignment.id}`, "DELETE");
  }

  return (
    <section className="assignments">
      <h2>Assignments</h2>

      <form className="assignment-form" onSubmit={handleAdd}>
        <label className="title-field">
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} required />
        </label>
        <label>
          Subject
          <input value={subject} onChange={(e) => setSubject(e.target.value)} />
        </label>
        <label>
          Due date
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </label>
        <button type="submit">Add</button>
      </form>

      {error && <p className="assignment-error" role="alert">{error}</p>}
      {loading && <p>Loading...</p>}
      {!loading && !error && assignments.length === 0 && (
        <p>No assignments yet. Add your first one above.</p>
      )}

      <ul className="assignment-list">
        {assignments.map((assignment) => (
          <li
            key={assignment.id}
            className={assignment.done ? "assignment-card done" : "assignment-card"}
          >
            <div className="assignment-info">
              <h3>{assignment.title}</h3>
              <p>{assignment.subject || "No subject"}</p>
              <p>Due: {formatDate(assignment.due_date)}</p>
            </div>
            <label className="assignment-done">
              <input
                type="checkbox"
                checked={Boolean(assignment.done)}
                onChange={() => handleToggle(assignment)}
              />
              Done
            </label>
            <button
              type="button"
              aria-label={`Delete ${assignment.title}`}
              onClick={() => handleDelete(assignment)}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default Assignments;
