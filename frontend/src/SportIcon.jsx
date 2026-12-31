import { getSportLook } from "./sportLooks.js";
import "./PartIcon.css";

// The symbol of a sport, like a bat for "Cricket". name is what you called it
function SportIcon({ name }) {
  const { symbol, move } = getSportLook(name);
  return (
    <svg className="part-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path className={move} d={symbol} />
    </svg>
  );
}

export default SportIcon;
