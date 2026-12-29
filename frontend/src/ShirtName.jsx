import { useEffect, useState } from "react";
import { getShirt, printShirt, saveShirt } from "./shirt.js";
import { getSpinner } from "./object3d/Spinner.js";

// The two boxes to change the name and the number on the back of the shirt
function ShirtName() {
  const [shirt, setShirt] = useState(getShirt);

  // Turn the person around while you type, so you can see his back
  useEffect(() => {
    const person = getSpinner(document.querySelector(".home-person .object3d"));
    if (!person) return;
    person.settle();
    // The shortest way from where he looks now to exactly half a turn
    const before = person.own;
    person.own += ((((180 - person.target) % 360) + 540) % 360) - 180;
    return () => {
      person.own = before;
    };
  }, []);

  function change(changes) {
    const newShirt = { ...shirt, ...changes };
    setShirt(newShirt);
    saveShirt(newShirt);
    printShirt(newShirt);
  }

  return (
    <div className="shirt-form">
      <label>
        Name
        <input
          value={shirt.name} maxLength="12" autoComplete="off" autoFocus
          onChange={(e) => change({ name: e.target.value })}
        />
      </label>
      <label>
        Number
        <input
          value={shirt.number} maxLength="2" autoComplete="off" inputMode="numeric"
          onChange={(e) => change({ number: e.target.value.replace(/\D/g, "") })} // digits only
        />
      </label>
    </div>
  );
}

export default ShirtName;
