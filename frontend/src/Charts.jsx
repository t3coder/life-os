import { formatWeekday, getDay, getLastDays } from "./dates.js";
import "./charts.css";

const HIGHEST = 78; // the tallest bar takes 78% of the space, so its number fits above it

// A bar chart. bars is a list of { label, value, text }. The last bar is highlighted.
// target draws a dashed line, for example at 130 g of protein
function Bars({ bars, target, description }) {
  const top = Math.max(...bars.map((bar) => bar.value), target ?? 0) || 1; // never divide by 0
  const height = (value) => `${(value / top) * HIGHEST}%`;

  return (
    <div className="bars" role="img" aria-label={description}>
      <div className="bars-plot">
        {target > 0 && <span className="bars-target" style={{ bottom: height(target) }} />}
        {bars.map((bar, i) => (
          <div key={i} className={i === bars.length - 1 ? "bar is-last" : "bar"}>
            {bar.value > 0 && <span>{bar.text}</span>}
            <i style={{ height: height(bar.value) }} />
          </div>
        ))}
      </div>
      <div className="bars-labels">{bars.map((bar, i) => <span key={i}>{bar.label}</span>)}</div>
    </div>
  );
}

// A card with one bar for each of the last 7 days.
// getValue(day) gives the number of that day, and format turns a number into short text
export function WeekCard({ title, now, getValue, format = String, target, className = "card half" }) {
  const bars = getLastDays(7, getDay(now)).map((day) => {
    const value = getValue(day);
    return { label: formatWeekday(day), value, text: format(value) };
  });
  const words = bars.map((bar) => `${bar.label} ${bar.value > 0 ? bar.text : "nothing"}`).join(", ");
  const isEmpty = bars.every((bar) => bar.value === 0);

  return (
    <section className={className}>
      <h3>{title}</h3>
      {isEmpty
        ? <p className="dim">Nothing logged yet.</p>
        : <Bars bars={bars} target={target} description={`${title}: ${words}`} />}
      {target > 0 && !isEmpty && <p className="dim small">Dashed line: target {format(target)}.</p>}
    </section>
  );
}

// One line that fills up: how far you are from a target
export function Meter({ value, target }) {
  return (
    <div className="meter">
      <i style={{ width: `${Math.min(100, (value / target) * 100)}%` }} />
    </div>
  );
}
