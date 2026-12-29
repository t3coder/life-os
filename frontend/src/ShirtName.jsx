import { setPreference, usePreference } from "./preferences.js";
import { printShirt } from "./shirt.js";

// The two boxes in Settings to change the name and the number on the back of the shirt
function ShirtName() {
  const shirt = usePreference("shirt");

  function change(changes) {
    setPreference("shirt", { ...shirt, ...changes });
    printShirt();
  }

  return (
    <div className="shirt-form">
      <label>
        Name
        <input
          value={shirt.name} maxLength="12" autoComplete="off"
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
