// Everything about days and times. A day is always text like "2026-12-28",
// because that is what the backend sends and what a date box needs

const DAY = 24 * 60 * 60 * 1000; // one day in milliseconds

const twoDigits = (n) => String(n).padStart(2, "0");

// The day of a date, like "2026-12-28"
export function getDay(date) {
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
}

// "2026-12-28" to a real date, at midnight where you are
function toDate(day) {
  return new Date(day + "T00:00");
}

// Making a formatter is slow, so each one is made once and then used for every date
const makeFormatter = (parts) => {
  const formatter = new Intl.DateTimeFormat("en-GB", parts);
  return (day) => formatter.format(toDate(day));
};

export const formatDate = makeFormatter({ weekday: "short", day: "numeric", month: "short", year: "numeric" }); // "Mon, 28 Dec 2026"
export const formatShort = makeFormatter({ day: "numeric", month: "short" }); // "28 Dec"
export const formatWeekday = makeFormatter({ weekday: "short" }); // "Mon"

// How many days until this day. 0 is today, 1 is tomorrow and -1 is yesterday
export function daysUntil(day, today) {
  return Math.round((toDate(day) - toDate(today)) / DAY);
}

// "Today", "Yesterday", "In 3 days", "4 days ago"
export function sayDay(day, today) {
  const days = daysUntil(day, today);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return days > 0 ? `In ${days} days` : `${-days} days ago`;
}

// The last few days, oldest first and today last
export function getLastDays(count, today) {
  return Array.from({ length: count }, (_, i) => {
    const date = toDate(today);
    date.setDate(date.getDate() - (count - 1 - i));
    return getDay(date);
  });
}

// 95 to "1h 35m"
export function formatMinutes(minutes) {
  const total = Math.round(minutes);
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) return `${rest}m`;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

// 95 to "1.6h", for places with little room
export function formatShortTime(minutes) {
  if (minutes < 60) return formatMinutes(minutes);
  return `${Number((minutes / 60).toFixed(1))}h`;
}

// 1509 seconds to "25:09", or "1:05:09" after an hour
export function formatTimer(totalSeconds) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  return (hours ? `${hours}:` : "") + `${twoDigits(minutes)}:${twoDigits(totalSeconds % 60)}`;
}

// "23:30:00" to "11:30 pm"
export function formatTime(time) {
  const [hours, minutes] = time.split(":").map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "am" : "pm"}`;
}

// "2026-12-30T12:31:00Z" to "Today, 12:31 pm", for when something happened
export function sayMoment(moment) {
  const date = new Date(moment);
  const clock = formatTime(`${date.getHours()}:${date.getMinutes()}`);
  return `${sayDay(getDay(date), getDay(new Date()))}, ${clock}`;
}
