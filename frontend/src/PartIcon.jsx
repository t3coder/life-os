import "./PartIcon.css";

// The small icons in the tab bar. Each one is made of a few lines, so a piece of it can move:
// the hands of the clock, a page of the book, the light of the lamp. PartIcon.css moves them
const ICONS = {
  today: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path className="hour-hand" d="M12 12l3.2 2" />
      <path className="minute-hand" d="M12 12V7.2" />
    </>
  ),
  study: (
    <>
      <path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5z" />
      <path className="book-page" d="M12 6.5C14 5 17 4.5 20.5 5v13c-3.5-.5-6.5 0-8.5 1.5z" />
    </>
  ),
  gym: <path className="dumbbell" d="M3 10v4M6.5 7v10M17.5 7v10M21 10v4M6.5 12h11" />,
  football: (
    <path
      className="ball"
      d="M20.7 12a8.7 8.7 0 1 1-17.4 0 8.7 8.7 0 0 1 17.4 0zM12 8.3l3.5 2.5-1.3 4.1H9.8l-1.3-4.1zM12 8.3v-5M15.5 10.8l4.7-1.5M14.2 14.9l2.9 4M9.8 14.9l-2.9 4M8.5 10.8L3.8 9.3"
    />
  ),
  food: (
    <path
      className="bowl"
      d="M3.5 11.5h17c0 3.6-2 6.5-5 7.8V20.5h-7v-1.2c-3-1.3-5-4.2-5-7.8zM6 11.5C6.3 8 8.8 6 12 6s5.7 2 6 5.5"
    />
  ),
  sleep: (
    <>
      <path className="light" d="M6 12h12l2.5 8h-17z" />
      <path className="shade" d="M9 4h6l3 8H6z" />
      <path d="M12 12v8M8.5 20h7" />
    </>
  ),
  fun: (
    <path
      className="controller"
      d="M7.5 7h9a4.5 4.5 0 0 1 4.4 3.6l.9 4.7a2.3 2.3 0 0 1-4 1.9L15.5 15h-7l-2.3 2.2a2.3 2.3 0 0 1-4-1.9l.9-4.7A4.5 4.5 0 0 1 7.5 7zM8 9.5v3M6.5 11h3M15.5 11h.01M17.5 11h.01"
    />
  ),
};

function PartIcon({ id }) {
  return <svg className="part-icon" viewBox="0 0 24 24" aria-hidden="true">{ICONS[id]}</svg>;
}

export default PartIcon;
