import { useState } from "react";
import { describeSet } from "./gymSets.js";

// One exercise in "Your workouts", with all its sets: "10 x 20kg, 8 x 20kg".
// "Remove" shows every set as a button, so you can take away one of them or all
function SetsLine({ name, sets, onRemove, onRemoveAll }) {
  const [isOpen, setIsOpen] = useState(false);
  const [busy, setBusy] = useState(false); // one at a time, because the set numbers change

  async function run(remove) {
    setBusy(true);
    await remove();
    setBusy(false);
  }

  return (
    <li className="row sets-line">
      <span>
        {name}
        {isOpen ? <small>Tap a set to remove it</small> : <small>{sets.map(describeSet).join(", ")}</small>}
      </span>
      <button
        type="button"
        className="chip"
        aria-label={isOpen ? `Done with ${name}` : `Remove ${name}`}
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        {isOpen ? "Done" : "Remove"}
      </button>
      {isOpen && (
        <div className="chips">
          {sets.map((set) => (
            <button
              key={set.id}
              type="button"
              className="chip"
              aria-label={`Remove set ${set.set_number}, ${describeSet(set)}`}
              disabled={busy}
              onClick={() => run(() => onRemove(set))}
            >
              {describeSet(set)} <span aria-hidden="true">×</span>
            </button>
          ))}
          {sets.length > 1 && (
            <button type="button" className="chip remove-all" disabled={busy} onClick={() => run(onRemoveAll)}>
              Remove all {sets.length}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

export default SetsLine;
