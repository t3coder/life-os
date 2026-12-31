import { CHARACTERS } from "./characters.js";
import { setPreference, usePreference } from "./preferences.js";
import "./CharacterPicker.css";

// The two buttons in Settings that change who stands on the home page
function CharacterPicker() {
  const chosen = usePreference("character");
  return (
    <fieldset className="characters">
      <legend className="dim small">Your character</legend>
      {CHARACTERS.map(([name, words]) => (
        <button
          key={name}
          type="button"
          className="chip"
          aria-pressed={name === chosen}
          onClick={() => setPreference("character", name)}
        >
          <img src={`/shots/${name}.webp`} alt="" />
          {words}
        </button>
      ))}
    </fieldset>
  );
}

export default CharacterPicker;
