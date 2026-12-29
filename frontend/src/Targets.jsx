import NumberBox from "./NumberBox.jsx";
import { useTargets } from "./useTargets.js";

// step="any" allows 7.5. The others are whole numbers
const FIELDS = [
  { name: "calories", label: "Calories", min: 500, max: 10000 },
  { name: "protein_g", label: "Protein (g)", min: 1, max: 500 },
  { name: "sleep_hours", label: "Sleep (hours)", min: 1, max: 16, step: "any" },
];

// Your daily targets. A change is saved when you leave the box or press Enter
function Targets() {
  const { targets, error, saveTargets } = useTargets();

  // You fill in hours, but the database counts minutes, like the focus timer does. 90 minutes is 1.5 hours
  const minutes = targets.study_minutes ?? null;
  const hours = minutes && Math.round(minutes / 0.6) / 100;

  return (
    <section id="targets" className="card half">
      <h3>Your daily targets</h3>
      <div className="form">
        {FIELDS.map(({ name, label, ...limits }) => (
          <label key={name} className="medium">
            {label}
            <NumberBox value={targets[name]} onSave={(value) => saveTargets({ [name]: value })} {...limits} />
          </label>
        ))}
        <label className="medium">
          Study (hours)
          <NumberBox
            value={hours} min="0.1" max="24" step="any"
            onSave={(value) => saveTargets({ study_minutes: value && Math.round(value * 60) })}
          />
        </label>
      </div>
      <p className="dim small">Leave a box empty if you don't want a target for it.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

export default Targets;
