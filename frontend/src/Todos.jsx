import { useState } from "react";
import { API } from "./api.js";
import { daysUntil, sayDay } from "./dates.js";
import LongList from "./LongList.jsx";
import RemoveButton from "./RemoveButton.jsx";
import { useLog } from "./useLog.js";

// Everything else you want to do today. The top 3 is for what matters most, and this list can be long
function Todos({ today }) {
  const { items, showAll, loading, saving, error, addItem, updateItem, removeItem } = useLog(`${API}/todos`);
  const [text, setText] = useState("");

  // The older ones you ticked just now. They stay in the list, so you can still untick them
  const [justTicked, setJustTicked] = useState([]);

  // Today's to-dos, and the ones from earlier days that you didn't finish
  const todos = items.filter(
    (todo) => todo.date === today || (todo.date < today && (!todo.done || justTicked.includes(todo.id)))
  );

  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (!text.trim()) return;
    const saved = await addItem({ text: text.trim(), date: today });
    if (saved) setText("");
  }

  function handleTick(todo) {
    setJustTicked((ids) => [...ids, todo.id]);
    // The backend leaves out what is older than a month and done, and this one has to stay
    if (daysUntil(todo.date, today) < -28) showAll();
    updateItem(todo.id, { done: !todo.done });
  }

  return (
    <section className="card full">
      <h3>To-do list</h3>
      <LongList items={todos} first={8}>
        {(todo) => (
          <li key={todo.id} className="row">
            <button type="button" className="tick" aria-pressed={todo.done} onClick={() => handleTick(todo)}>
              <span>
                {todo.text}
                {todo.date !== today && <small>From {sayDay(todo.date, today).toLowerCase()}</small>}
              </span>
            </button>
            <RemoveButton name={todo.text} onClick={() => removeItem(todo, todo.text)} />
          </li>
        )}
      </LongList>
      {loading && <p className="dim">Loading...</p>}
      {!loading && !error && todos.length === 0 && <p className="dim">Nothing to do yet. Add something here.</p>}

      <form className="one-line" onSubmit={handleAdd}>
        <input
          aria-label="A new to-do"
          placeholder="Something to do today"
          maxLength="200"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit" className="button" disabled={saving}>Add</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

export default Todos;
