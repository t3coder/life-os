import { useEffect, useState } from "react";
import { setPreference, usePreference } from "./preferences.js";
import { bestSpeaker, loadVoices, NATURAL, speak, stopSpeaking } from "./speech.js";
import { rankVoices, voiceLabel } from "./speechText.js";

// Lets you choose who reads the replies aloud, and hear that voice
function SpeakerPicker() {
  const [voices, setVoices] = useState(null); // null while the browser looks for its voices
  const chosen = usePreference("speaker");

  useEffect(() => {
    let isOpen = true;
    loadVoices().then((found) => isOpen && setVoices(found));
    return () => {
      isOpen = false;
      stopSpeaking();
    };
  }, []);

  if (!voices) return null;
  const device = rankVoices(voices);
  const all = [...NATURAL.map(([id]) => `groq:${id}`), ...device.map(({ name }) => `device:${name}`)];
  return (
    <>
      <label className="microphone small">
        <span className="dim">Voice</span>
        <select
          value={all.includes(chosen) ? chosen : bestSpeaker(voices)}
          onChange={(event) => setPreference("speaker", event.target.value)}
        >
          <optgroup label="Natural (Groq)">
            {NATURAL.map(([id, name]) => <option key={id} value={`groq:${id}`}>{name}</option>)}
          </optgroup>
          {device.length > 0 && (
            <optgroup label="In this browser">
              {device.map((voice) => <option key={voice.name} value={`device:${voice.name}`}>{voiceLabel(voice)}</option>)}
            </optgroup>
          )}
        </select>
      </label>
      <button type="button" className="chip more" onClick={() => speak("Hi, I added 100 grams of paneer to your lunch.")}>
        Play sample
      </button>
    </>
  );
}

export default SpeakerPicker;
