import { useEffect, useRef, useState } from "react";
import { formatDate, getDay } from "./dates.js";
import { checkBackup, downloadBackup, forgetMessage, getMessage, importBackup, resetData, sayRows } from "./myData.js";

const WORD = "RESET"; // the backend checks the same word (backend/backup.py)

// The names of the parts are the ones in backup.py
const PARTS = [
  ["everything", "Everything"],
  ["today", "Only Today (top 3 and to-dos)"],
  ["study", "Only Study (subjects, sessions, assignments)"],
  ["gym", "Only Gym"],
  ["sports", "Only Sports (sessions and your sports)"],
  ["food", "Only Food (meals and my foods)"],
  ["sleep", "Only Sleep"],
  ["fun", "Only Fun"],
  ["targets", "Only the targets"],
  ["body", "Only weight and height"],
];

function MyData() {
  const [message] = useState(getMessage); // what happened just before the page loaded again
  const cardRef = useRef(null);
  useEffect(() => {
    if (message) cardRef.current.scrollIntoView({ block: "center" });
    return forgetMessage; // so you only see it once
  }, [message]);

  return (
    <section ref={cardRef} className="card full">
      <h3>My data</h3>
      {message && <p role="status">{message}</p>}
      <Export />
      <Import />
      <Reset />
    </section>
  );
}

// The button that saves a backup. onDone is called when that worked. With a password the file is locked
function BackupButton({ children, onDone, password }) {
  const [state, setState] = useState(""); // "", "busy", "done" or an error

  async function handleClick() {
    setState("busy");
    const { error } = await downloadBackup(password);
    setState(error ?? "done");
    if (!error) onDone?.();
  }

  return (
    <>
      <button type="button" className="button" disabled={state === "busy"} onClick={handleClick}>{children}</button>
      {state === "done" && <span className="dim" role="status">Saved in your downloads.</span>}
      {state && state !== "busy" && state !== "done" && <span className="error" role="alert">{state}</span>}
    </>
  );
}

function Export() {
  const [password, setPassword] = useState("");
  return (
    <div className="setting">
      <h4>Export</h4>
      <p className="dim">Everything you logged and your settings, in one JSON file.</p>
      <div className="form">
        <label className="wide">
          Password for the file, optional
          <input type="password" maxLength={200} autoComplete="off" value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <BackupButton password={password}>Export everything</BackupButton>
      </div>
      <p className="dim small">With a password nobody else can read the file. If you forget it, nobody can open it, also not you.</p>
    </div>
  );
}

function Import() {
  const [backup, setBackup] = useState(null); // the file, once it is checked
  const [locked, setLocked] = useState(null); // a file that needs a password first
  const [password, setPassword] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleFile(event) {
    const [file] = event.target.files;
    event.target.value = ""; // so you can pick the same file again
    if (file) check(file);
  }

  async function check(file, password) {
    setBackup(null);
    setError("");
    setIsBusy(true);
    const answer = await checkBackup(file, password);
    setIsBusy(false);
    setPassword("");
    setLocked(answer.needsPassword ? file : null);
    if (answer.error) setError(answer.error);
    else if (!answer.needsPassword) setBackup(answer);
  }

  function handleOpen(event) {
    event.preventDefault();
    check(locked, password);
  }

  async function handleImport() {
    setError("");
    setIsBusy(true);
    const answer = await importBackup(backup.content); // if it worked, the page loads again
    if (!answer.error) return;
    setIsBusy(false);
    setBackup(null);
    setError(answer.error);
  }

  const madeOn = backup && !Number.isNaN(Date.parse(backup.exported_at)) ? getDay(new Date(backup.exported_at)) : null;
  return (
    <div className="setting">
      <h4>Import</h4>
      <p className="dim">Put an exported file back. The whole file is checked before anything is saved.</p>
      {!backup && (
        <label className="button file-button">
          {isBusy ? "Checking..." : "Choose a file"}
          <input type="file" accept=".json,application/json" className="sr-only" disabled={isBusy} onChange={handleFile} />
        </label>
      )}
      {locked && (
        <form className="form" onSubmit={handleOpen}>
          <label className="wide">
            The password of {locked.name}
            <input type="password" required maxLength={200} autoComplete="off" value={password} onChange={(event) => setPassword(event.target.value)} />
          </label>
          <button className="button" disabled={isBusy}>Open it</button>
        </form>
      )}
      {backup && (
        <>
          <p>
            This file is fine. It has {sayRows(backup.rows)}{madeOn && ` and is from ${formatDate(madeOn)}`}.
            {backup.has_data && " Importing it replaces everything that is in Tracko now, also your settings."}
          </p>
          <div className="buttons">
            {backup.has_data && <BackupButton>Download a backup of now</BackupButton>}
            <button type="button" className={backup.has_data ? "button danger" : "button"} disabled={isBusy} onClick={handleImport}>
              {backup.has_data ? "Replace everything" : "Import"}
            </button>
            <button type="button" className="quiet-button" disabled={isBusy} onClick={() => setBackup(null)}>Cancel</button>
          </div>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

// Three steps: say what, get a backup, and type the word. Only then the red button works
function Reset() {
  const [part, setPart] = useState("everything");
  const [step, setStep] = useState("choose"); // "choose", "backup" or "word"
  const [word, setWord] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const name = PARTS.find(([id]) => id === part)[1];

  function startOver() {
    setStep("choose");
    setWord("");
    setError("");
  }

  async function handleReset(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (word !== WORD) return;
    setError("");
    setIsBusy(true);
    const answer = await resetData(word, part, name.replace(/^Only (the )?| \(.*/g, "").replace(/^./, (a) => a.toUpperCase()));
    if (!answer.error) return; // the page loads again
    setIsBusy(false);
    setError(answer.error);
  }

  return (
    <div className="setting">
      <h4>Reset</h4>
      <p className="dim">Deletes what you logged and starts empty. You can do it for one part, or for everything.</p>
      <div className="one-line reset-choice">
        <select aria-label="What to reset" value={part} disabled={step !== "choose"} onChange={(e) => setPart(e.target.value)}>
          {PARTS.map(([id, text]) => <option key={id} value={id}>{text}</option>)}
        </select>
        {step === "choose"
          ? <button type="button" className="button" onClick={() => setStep("backup")}>Reset...</button>
          : <button type="button" className="quiet-button" disabled={isBusy} onClick={startOver}>Cancel</button>}
      </div>

      {step !== "choose" && (
        <>
          <p>First save a backup. With that file you can put everything back.</p>
          <div className="buttons">
            <BackupButton onDone={() => setStep("word")}>Download a backup</BackupButton>
            {step === "backup" && (
              <button type="button" className="quiet-button" onClick={() => setStep("word")}>Go on without one</button>
            )}
          </div>
        </>
      )}

      {step === "word" && (
        <form className="form" onSubmit={handleReset}>
          <label className="wide">
            Type {WORD} to delete {part === "everything" ? "everything you logged and your settings" : "this part"}
            <input autoComplete="off" autoCapitalize="characters" value={word} onChange={(e) => setWord(e.target.value)} />
          </label>
          <button type="submit" className="button danger" disabled={word !== WORD || isBusy}>
            {part === "everything" ? "Reset everything" : `Reset ${name.replace(/^Only/, "only").replace(/ \(.*/, "")}`}
          </button>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

export default MyData;
