import { useState } from "react";
import PartIcon from "./PartIcon.jsx";
import { PARTS } from "./parts.js";
import SportIcon from "./SportIcon.jsx";
import "./Dock.css";

// The bar at the bottom, to go to any part.
// On a laptop it shows once a part is open. On a phone it is always there.
// sport is the one you did last, and Sports gets its symbol
function Dock({ part, sport, onPick }) {
  // Counts the taps. A new key makes React draw the icon again, so it also moves when you tap the same part twice
  const [taps, setTaps] = useState(0);

  function handlePick(item) {
    setTaps(taps + 1);
    onPick(item);
  }

  return (
    <nav className={part ? "dock is-open" : "dock"} aria-label="Parts">
      <div className="dock-rail" style={{ "--part": part?.color, "--place": PARTS.indexOf(part) }}>
        {part && <span className="dock-line" />}
        {PARTS.map((item) => {
          const isOpen = item === part;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isOpen ? "page" : undefined}
              onClick={() => handlePick(item)}
            >
              {item.id === "sports"
                ? <SportIcon key={isOpen ? taps : "still"} name={sport} />
                : <PartIcon key={isOpen ? taps : "still"} id={item.id} />}
              {item.name}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export default Dock;
