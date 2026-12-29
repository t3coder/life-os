import { useEffect, useState } from "react";
import { setPreference, usePreference } from "./preferences.js";
import { listMicrophones } from "./recorder.js";

// Shows which microphone is used, and lets you take another one. The chat and Settings both have it.
// The browser only tells the names after you have allowed the microphone. Until then you see "children"
function MicrophonePicker({ disabled = false, children = null }) {
  const [microphones, setMicrophones] = useState([]);
  const chosen = usePreference("microphone");

  // Look again when you plug one in or take one out, and when a recording starts or stops
  useEffect(() => {
    const update = () => listMicrophones().then(setMicrophones);
    update();
    navigator.mediaDevices?.addEventListener("devicechange", update);
    return () => navigator.mediaDevices?.removeEventListener("devicechange", update);
  }, [disabled]);

  if (microphones.length === 0) return children;
  return (
    <label className="microphone small">
      <span className="dim">Microphone</span>
      <select
        // If yours is unplugged, the normal one is used
        value={microphones.some(({ id }) => id === chosen) ? chosen : ""}
        disabled={disabled}
        onChange={(event) => setPreference("microphone", event.target.value)}
      >
        {microphones.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  );
}

export default MicrophonePicker;
