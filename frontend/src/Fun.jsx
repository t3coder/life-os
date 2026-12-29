import { useState } from "react";
import { API } from "./api.js";
import { Meter } from "./Charts.jsx";
import { formatMinutes } from "./dates.js";
import LongList from "./LongList.jsx";
import RemoveButton from "./RemoveButton.jsx";
import { pickFun } from "./summary.js";
import { useLog } from "./useLog.js";

const API_URL = `${API}/fun`;

// Movies to watch, games to play, and help with choosing
function Fun() {
  const { items, loading, updateItem, removeItem } = useLog(API_URL);
  const playing = items.filter((item) => item.status === "playing");
  const done = items.filter((item) => item.status === "done");
  const listOf = (kind) => items.filter((item) => item.kind === kind && item.status === "want");

  return (
    <>
      <Picker items={items} />

      <section className="card third">
        <h3>Playing now</h3>
        {playing.length === 0 && <p className="dim">No game on the go.</p>}
        {playing.map((game) => (
          <div key={game.id} className="playing">
            <p><b>{game.title}</b> <span>{game.progress}%</span></p>
            <Meter value={game.progress} target={100} />
            <div className="chips">
              <button
                type="button"
                className="chip"
                onClick={() => updateItem(game.id, { progress: Math.min(100, game.progress + 10) })}
              >
                +10%
              </button>
              <button type="button" className="chip" onClick={() => updateItem(game.id, { status: "done", progress: 100 })}>
                Finished
              </button>
            </div>
          </div>
        ))}
      </section>

      <WaitingList
        title="Movies to watch" items={listOf("movie")} loading={loading} action="Watched"
        onAction={(movie) => updateItem(movie.id, { status: "done" })} onRemove={(item) => removeItem(item, item.title)}
      />
      <WaitingList
        title="Games to play" items={listOf("game")} loading={loading} action="Start"
        onAction={(game) => updateItem(game.id, { status: "playing" })} onRemove={(item) => removeItem(item, item.title)}
      />

      <section className="card half">
        <h3>Finished</h3>
        {!loading && done.length === 0 && <p className="dim">Nothing yet.</p>}
        <LongList items={done} first={5}>
          {(item) => (
            <li key={item.id} className="row">
              <span>{item.title}</span>
              <Stars title={item.title} rating={item.rating} onRate={(rating) => updateItem(item.id, { rating })} />
            </li>
          )}
        </LongList>
      </section>

      <AddForm />

      {/* The licence of the controller asks for this line, so please keep it */}
      <p className="card-credit">
        Controller model: <a href="https://sketchfab.com/3d-models/game-controller-version-1-370605dc38244553bc339afb5cab4e2c" target="_blank" rel="noreferrer">Game Controller, Version 1</a> by
        Reality_3D, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>, relit and rendered.
      </p>
    </>
  );
}

// Suggestions. You say what and how long, and pickFun in summary.js does the thinking
function Picker({ items }) {
  const [kind, setKind] = useState("any");
  const [freeMinutes, setFreeMinutes] = useState(180);
  const picks = pickFun(items, kind, freeMinutes);

  return (
    <section className="card two-thirds">
      <h3>Suggestions</h3>
      <Choices value={kind} onChange={setKind} options={[["any", "Anything"], ["movie", "A movie"], ["game", "A game"]]} />
      <Choices value={freeMinutes} onChange={setFreeMinutes} options={[[30, "30 min free"], [60, "1 hour"], [180, "3 hours"]]} />
      <ul className="rows">
        {picks.map(({ item, reason }) => (
          <li key={item.id} className="row">
            <span><b>{item.title}</b><small>{reason}</small></span>
            <span>{formatMinutes(item.minutes)}</span>
          </li>
        ))}
      </ul>
      {picks.length === 0 && <p>Nothing on your list fits. Try more time, or add something below.</p>}
    </section>
  );
}

function Choices({ value, options, onChange }) {
  return (
    <div className="chips">
      {options.map(([option, name]) => (
        <button key={option} type="button" className="chip" aria-pressed={option === value} onClick={() => onChange(option)}>
          {name}
        </button>
      ))}
    </div>
  );
}

function WaitingList({ title, items, loading, action, onAction, onRemove }) {
  return (
    <section className="card half">
      <h3>{title}</h3>
      {!loading && items.length === 0 && <p className="dim">Nothing here. Add one below.</p>}
      <LongList items={items} first={5}>
        {(item) => (
          <li key={item.id} className="row">
            <span>
              {item.title}
              <small>{formatMinutes(item.minutes)}{item.mood && `, ${item.mood}`}</small>
            </span>
            <button type="button" className="chip" onClick={() => onAction(item)}>{action}</button>
            <RemoveButton name={item.title} onClick={() => onRemove(item)} />
          </li>
        )}
      </LongList>
    </section>
  );
}

function Stars({ title, rating, onRate }) {
  return (
    <span className="stars">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          aria-label={`Give ${title} ${n} of 5 stars`}
          aria-pressed={n === rating}
          className={n <= (rating ?? 0) ? "is-on" : undefined}
          onClick={() => onRate(n)}
        >
          ★
        </button>
      ))}
    </span>
  );
}

function AddForm() {
  const { saving, error, addItem } = useLog(API_URL);
  const [kind, setKind] = useState("movie");
  const [title, setTitle] = useState("");
  const [minutes, setMinutes] = useState("");
  const [mood, setMood] = useState("");

  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (!title.trim()) return;
    const saved = await addItem({
      kind: kind,
      title: title.trim(),
      minutes: Number(minutes),
      mood: mood.trim().toLowerCase() || null,
    });
    if (saved) {
      setTitle("");
      setMinutes("");
      setMood("");
    }
  }

  return (
    <section className="card half">
      <h3>Add to a list</h3>
      <form className="form" onSubmit={handleAdd}>
        <label className="medium">
          Kind
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="movie">Movie</option>
            <option value="game">Game</option>
          </select>
        </label>
        <label className="wide">
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} required />
        </label>
        <label className="medium">
          {kind === "movie" ? "Minutes long" : "Minutes in one go"}
          <input
            type="number" min="1" max="600" required
            value={minutes} onChange={(e) => setMinutes(e.target.value)}
          />
        </label>
        <label className="medium">
          Mood, optional
          <input value={mood} onChange={(e) => setMood(e.target.value)} placeholder="funny" />
        </label>
        <button type="submit" className="button main" disabled={saving}>Add</button>
      </form>
      <p className="dim small">Suggestions use moods and your star ratings.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

export default Fun;
