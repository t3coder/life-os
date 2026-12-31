import { useEffect, useRef, useState } from "react";
import { version } from "../package.json";
import { askBackend } from "./account.js";
import AccountCard from "./AccountCard.jsx";
import CharacterPicker from "./CharacterPicker.jsx";
import { ControllerCredit, PersonCredit } from "./Credits.jsx";
import MicrophonePicker from "./MicrophonePicker.jsx";
import MyData from "./MyData.jsx";
import NumberBox from "./NumberBox.jsx";
import { setPreference, usePreference } from "./preferences.js";
import Security from "./Security.jsx";
import ShirtName from "./ShirtName.jsx";
import SpeakerPicker from "./SpeakerPicker.jsx";
import Targets from "./Targets.jsx";
import { useBody } from "./useBody.js";
import "./Settings.css";

const ON_OFF = [[true, "On"], [false, "Off"]];

// The page behind the gear. It lies on top of the page you were on, so that one is still there when you go back.
// section is the id of a card to scroll to, or undefined
function Settings({ section, onBack }) {
  const pageRef = useRef(null);

  useEffect(() => {
    pageRef.current.focus({ preventScroll: true }); // so the arrows and Tab work here
    if (section) document.getElementById(section).scrollIntoView();
  }, [section]);

  function handleKey(event) {
    if (event.key !== "Escape") return;
    if (event.target.matches("input, select")) event.target.blur(); // stop typing, but stay here
    else onBack();
  }

  return (
    <main ref={pageRef} className="settings" tabIndex={-1} aria-label="Settings" onKeyDown={handleKey}>
      <header className="settings-head">
        <button type="button" className="round-button left" aria-label="Back" onClick={onBack} />
        <h2>Settings</h2>
      </header>
      <div className="cards">
        <Profile />
        <Look />
        <Targets />
        <Timers />
        <Voice />
        <Security />
        <AccountCard />
        <MyData />
        <About />
      </div>
    </main>
  );
}

// A few buttons where one is chosen. options is a list of [value, words]
function Choice({ label, name, options }) {
  const chosen = usePreference(name);
  return (
    <fieldset className="setting">
      <legend className="dim small">{label}</legend>
      <div className="chips">
        {options.map(([value, words]) => (
          <button
            key={words}
            type="button"
            className="chip"
            aria-pressed={value === chosen}
            onClick={() => setPreference(name, value)}
          >
            {words}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Profile() {
  const { body, error, saveBody } = useBody();
  return (
    <section className="card half">
      <h3>Profile</h3>
      <CharacterPicker />
      <ShirtName />
      <div className="form">
        <label>
          Weight (kg)
          <NumberBox value={body.weight_kg} onSave={(weight_kg) => saveBody({ weight_kg })} min="30" max="200" step="any" />
        </label>
        <label>
          Height (cm), optional
          <NumberBox value={body.height_cm} onSave={(height_cm) => saveBody({ height_cm })} min="80" max="250" step="any" />
        </label>
      </div>
      <p className="dim small">The name and number are on the shirt. Sports use your weight for the calories.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function Look() {
  return (
    <section className="card half">
      <h3>Look</h3>
      <Choice label="Colours" name="look" options={[["dark", "Dark"], ["light", "Light"], ["device", "Same as my device"]]} />
      <Choice label="Reduce motion" name="lessMotion" options={ON_OFF} />
      <p className="dim small">If your device already asks for less motion, Tracko always does that.</p>
    </section>
  );
}

function Timers() {
  const focusMinutes = usePreference("focusMinutes");
  const restSeconds = usePreference("restSeconds");
  return (
    <section className="card half">
      <h3>Focus timer and gym</h3>
      <div className="form">
        <label>
          Focus time (minutes)
          <NumberBox value={focusMinutes} onSave={(n) => setPreference("focusMinutes", n)} min="1" max="600" />
        </label>
        <label>
          Rest after a set (seconds)
          <NumberBox value={restSeconds} onSave={(n) => setPreference("restSeconds", n)} min="15" max="600" />
        </label>
      </div>
      <Choice label="Sound when the rest is over, and with notifications" name="sound" options={ON_OFF} />
      <p className="dim small">Leave the focus time empty if you don&apos;t plan a length.</p>
    </section>
  );
}

function Voice() {
  return (
    <section className="card full">
      <h3>pAI and voice</h3>
      <GroqStatus />
      <p className="dim small">
        When you ask pAI something, your message and a short summary of your data go to Groq, the company that runs the AI.
        Recordings go there too. Tracko doesn&apos;t save the chat or your voice.
      </p>
      <div className="voice-choices">
        <Choice label="Read replies to your voice aloud" name="readAloud" options={ON_OFF} />
        <Choice
          label="The mic stops after this much silence" name="silence"
          options={[[1, "1 s"], [1.5, "1.5 s"], [2, "2 s"], [3, "3 s"], [5, "5 s"]]}
        />
        <div className="setting"><SpeakerPicker /></div>
        <Choice label="Voice speed" name="voiceSpeed" options={[[0.8, "Slow"], [1, "Normal"], [1.25, "Fast"], [1.5, "Faster"]]} />
        <div className="setting"><Microphone /></div>
      </div>
    </section>
  );
}

function Microphone() {
  const [tries, setTries] = useState(0); // a new key makes the picker look again
  const [error, setError] = useState("");

  // The browser asks you once. The microphone goes off again straight away
  async function handleAllow() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      setTries(tries + 1);
    } catch {
      setError("The microphone is blocked or not there. Click the icon left of the web address to allow it.");
    }
  }

  return (
    <>
      <MicrophonePicker key={tries}>
        <div className="setting">
          <p className="dim small">Your browser shows the microphones after you allow them.</p>
          <button type="button" className="chip more" onClick={handleAllow}>Choose a microphone</button>
        </div>
      </MicrophonePicker>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

// Asks the backend if Groq accepts the key. It only says yes or no
function GroqStatus() {
  const [connected, setConnected] = useState(null); // null while it is checking
  useEffect(() => {
    let isOpen = true;
    askBackend("/groq")
      .then((res) => res.json())
      .then((answer) => answer.connected === true, () => false)
      .then((answer) => isOpen && setConnected(answer));
    return () => {
      isOpen = false;
    };
  }, []);

  if (connected === null) return <p className="dim" role="status">Checking Groq...</p>;
  return <p className={connected ? undefined : "error"} role="status">{connected ? "Groq connected" : "Groq not connected"}</p>;
}

function About() {
  return (
    <section className="card full about">
      <h3>About</h3>
      <p>Tracko version {version}</p>
      <p className="dim small">
        The 3D objects are the man, the woman, the clock, book, dumbbell, ball, bowl, lamp and controller, rendered in Blender.
      </p>
      <p className="dim small"><ControllerCredit /></p>
      <p className="dim small"><PersonCredit /></p>
    </section>
  );
}

export default Settings;
