import { formatWeekday, getDay, getLastDays } from "./dates.js";
import { getPart } from "./parts.js";
import "./WeekGrid.css";

// Which parts did something on this day? Every rule looks at the lists and says yes or no
const RULES = {
  study: ({ sessions }, day) => sessions.some((s) => s.ended_at && getDay(new Date(s.started_at)) === day),
  gym: ({ workouts }, day) => workouts.some((w) => w.date === day),
  football: ({ football }, day) => football.some((f) => f.date === day),
  food: ({ meals }, day) => meals.some((m) => m.date === day),
  sleep: ({ sleep }, day) => sleep.some((s) => s.date === day),
};

// The last 7 days: a filled dot means you logged something for that part on that day
function WeekGrid({ lists, now }) {
  const days = getLastDays(7, getDay(now));

  return (
    <span className="week-grid" role="img" aria-label={describe(lists, days)}>
      <span />
      {days.map((day) => <span key={day} className="week-day">{formatWeekday(day)}</span>)}
      {Object.entries(RULES).map(([id, isLogged]) => (
        <WeekRow key={id} part={getPart(id)} filled={days.map((day) => isLogged(lists, day))} />
      ))}
    </span>
  );
}

function WeekRow({ part, filled }) {
  return (
    <>
      <span>{part.name}</span>
      {filled.map((isFilled, i) => (
        <span key={i} className={isFilled ? "week-dot filled" : "week-dot"} />
      ))}
    </>
  );
}

// The same thing in words, for people who use a screen reader
function describe(lists, days) {
  const rows = Object.entries(RULES).map(([id, isLogged]) => {
    const count = days.filter((day) => isLogged(lists, day)).length;
    return `${getPart(id).name} ${count} of 7`;
  });
  return `Days logged this week: ${rows.join(", ")}`;
}

export default WeekGrid;
