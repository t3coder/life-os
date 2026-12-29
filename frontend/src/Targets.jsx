import { useTargets } from "./useTargets.js";

// step="any" allows 7.5. The others are whole numbers
const FIELDS = [
  { name: "study_minutes", label: "Study (minutes)", min: 1, max: 1440 },
  { name: "protein_g", label: "Protein (g)", min: 1, max: 500 },
  { name: "calories", label: "Calories", min: 500, max: 10000 },
  { name: "sleep_hours", label: "Sleep (hours)", min: 1, max: 16, step: "any" },
];

// Your daily targets. A change is saved when you leave the box or press Enter
function Targets() {
  const { targets, error, saveTargets } = useTargets();

  function handleSave(event) {
    const { name, value } = event.target;
    if (!event.target.reportValidity()) return; // the browser says what is wrong
    const target = value === "" ? null : Number(value);
    if (target !== (targets[name] ?? null)) saveTargets({ [name]: target });
  }

  return (
    <section className="card full">
      <h3>Your daily targets</h3>
      <div className="form">
        {FIELDS.map(({ name, label, ...limits }) => (
          <label key={name}>
            {label}
            <input
              key={targets[name]} // fill in the box again when the saved number changes
              type="number"
              name={name}
              defaultValue={targets[name] ?? ""}
              onBlur={handleSave}
              onKeyDown={(event) => event.key === "Enter" && event.target.blur()}
              {...limits}
            />
          </label>
        ))}
      </div>
      <p className="dim small">Leave a box empty if you don't want a target for it.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

export default Targets;
