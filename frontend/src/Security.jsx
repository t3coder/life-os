import { useEffect, useState } from "react";
import { account, loadAbout, lockNow, send, askBackend, sendSure, useAbout } from "./account.js";
import { sayMoment } from "./dates.js";
import { canUsePasskeys, makePasskey } from "./passkey.js";
import { setPreference, usePreference } from "./preferences.js";
import "./Security.css";

// Settings: everything that keeps other people out. All of it is a choice, and off until you turn it on.
// The backend does the real work (backend/account_routes.py). Here are only the buttons for it
function Security() {
  const about = useAbout();
  useEffect(() => {
    loadAbout();
  }, []);

  return (
    <section id="security" className="card full security">
      <h3>Security</h3>
      {account.is_demo && <p className="dim">A demo has no password, so there is nothing to protect here. Make an account to use these.</p>}
      {!account.is_demo && !about && <p className="dim" role="status">Loading...</p>}
      {!account.is_demo && about && (
        <>
          <TwoStep about={about} />
          <Passkeys about={about} />
          <AppLock about={about} />
          <HideScreen />
          <Devices />
          <Events />
        </>
      )}
    </section>
  );
}

// One line: what it is, how it is now, and a button that opens the rest below it
function Line({ title, state, words, button, isOpen, onToggle, children }) {
  return (
    <div className="security-line">
      <div className="security-top">
        <h4>{title} <span className="security-state">{state}</span></h4>
        {button && (
          <button type="button" className="chip" aria-expanded={isOpen} aria-label={`${button}: ${title}`} onClick={onToggle}>{button}</button>
        )}
        <p className="dim small">{words}</p>
      </div>
      {isOpen && <div className="security-more">{children}</div>}
    </div>
  );
}

// Runs something, remembers if it is busy and what went wrong, and then asks the backend how it is now
function useAction() {
  const [error, setError] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  async function run(action) {
    setIsBusy(true);
    setError("");
    const answer = await action();
    setError(answer.error ?? "");
    await loadAbout();
    setIsBusy(false);
    return answer;
  }
  return { run, isBusy, error, message: error && <p className="error" role="alert">{error}</p> };
}

// ---------- The two-step login ----------

const STEPS = { "": "Off", app: "On, with your app", email: "On, by email" };

function TwoStep({ about }) {
  const [isOpen, setIsOpen] = useState(false);
  const [setup, setSetup] = useState(null); // { kind, secret, squares } while you turn it on
  const [codes, setCodes] = useState(null); // the new backup codes. You see them once
  const { run, isBusy, message } = useAction();
  const isOn = about.two_step !== "";

  async function start(kind) {
    const answer = await run(() => sendSure("/two-step/start", { kind }));
    if (!answer.error) setSetup({ ...answer, kind });
  }

  async function finish(code) {
    const answer = await run(() => sendSure("/two-step/on", { kind: setup.kind, code }));
    if (answer.error) return;
    setSetup(null);
    setCodes(answer.codes);
  }

  async function renewCodes() {
    const answer = await run(() => sendSure("/two-step/codes"));
    if (!answer.error) setCodes(answer.codes);
  }

  return (
    <Line
      title="Two-step login" state={STEPS[about.two_step]} button={isOpen ? "Close" : isOn ? "Change" : "Turn on"}
      words="After your password you also type a code from your phone. So somebody who knows your password still can't get in."
      isOpen={isOpen} onToggle={() => { setIsOpen(!isOpen); setSetup(null); setCodes(null); }}
    >
      {codes && <BackupCodes codes={codes} onDone={() => { setCodes(null); setIsOpen(false); }} />}
      {!codes && setup && <Setup setup={setup} email={about.email} isBusy={isBusy} onCode={finish} />}
      {!codes && !setup && !isOn && (
        <>
          <p>How do you want to get the code?</p>
          <div className="buttons">
            <button type="button" className="button" disabled={isBusy} onClick={() => start("app")}>With an app on my phone</button>
            {about.can_mail && (
              <button type="button" className="button" disabled={isBusy || !about.email_ok} onClick={() => start("email")}>By email</button>
            )}
          </div>
          <p className="dim small">
            The app is safer. Google Authenticator, Microsoft Authenticator and many password managers all work, and they need no internet.
            {about.can_mail && !about.email_ok && " For email, first click the link that we sent you."}
          </p>
        </>
      )}
      {!codes && !setup && isOn && (
        <>
          <p>You have {about.codes_left} {about.codes_left === 1 ? "backup code" : "backup codes"} left, for when you don&apos;t have your phone.</p>
          <div className="buttons">
            <button type="button" className="button" disabled={isBusy} onClick={renewCodes}>Make new backup codes</button>
            <button type="button" className="button" disabled={isBusy} onClick={() => run(() => sendSure("/two-step/off"))}>Turn it off</button>
          </div>
        </>
      )}
      {message}
    </Line>
  );
}

function Setup({ setup, email, isBusy, onCode }) {
  const [code, setCode] = useState("");
  return (
    <form className="security-setup" onSubmit={(event) => { event.preventDefault(); onCode(code); }}>
      {setup.kind === "app" ? (
        <>
          <p>1. Open the app on your phone and scan this. Or type the letters below it.</p>
          <Squares rows={setup.squares} />
          <code className="security-secret">{setup.secret}</code>
          <p>2. The app shows 6 numbers now. Type them here.</p>
        </>
      ) : (
        <p>We sent 6 numbers to {email}. Type them here.</p>
      )}
      <div className="form">
        <label className="medium">
          The code
          <input required inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(event) => setCode(event.target.value)} />
        </label>
        <button className="button" disabled={isBusy}>Turn it on</button>
      </div>
    </form>
  );
}

// The QR code, drawn here. Its secret never goes to another website
function Squares({ rows }) {
  const path = rows.map((row, y) => [...row].map((square, x) => (square === "1" ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("");
  return (
    <svg className="security-squares" viewBox={`-4 -4 ${rows.length + 8} ${rows.length + 8}`} role="img" aria-label="QR code for your authenticator app" shapeRendering="crispEdges">
      <rect x="-4" y="-4" width="100%" height="100%" fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

function BackupCodes({ codes, onDone }) {
  const [words, setWords] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setWords("Copied. Paste them somewhere safe, like your password manager.");
    } catch {
      setWords("Your browser doesn't allow that. Write them down.");
    }
  }
  return (
    <>
      <p>The two-step login is on. These are your backup codes, for when you don&apos;t have your phone. Each one works once.</p>
      <ul className="security-codes">{codes.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
      <p className="dim small">You won&apos;t see them again, and without your phone or these codes nobody can get in. Also not you.</p>
      <div className="buttons">
        <button type="button" className="button" onClick={copy}>Copy them</button>
        <button type="button" className="button" onClick={onDone}>I saved them</button>
      </div>
      {words && <p role="status">{words}</p>}
    </>
  );
}

// ---------- Fingerprint or face ----------

function Passkeys({ about }) {
  const [isOpen, setIsOpen] = useState(false);
  const [keys, setKeys] = useState([]);
  const { run, isBusy, message } = useAction();

  const load = () => loadList("/passkeys", setKeys);

  async function add() {
    const answer = await run(async () => {
      const options = await sendSure("/passkeys/start");
      if (options.error) return options;
      const made = await makePasskey(options);
      return made.error ? made : sendSure("/passkeys", made);
    });
    if (!answer.error) load();
  }

  async function remove(id) {
    await run(() => sendSure(`/passkeys/${id}`, {}, "DELETE"));
    load();
  }

  return (
    <Line
      title="Fingerprint or face" state={about.passkeys ? `${about.passkeys} ${about.passkeys === 1 ? "device" : "devices"}` : "Off"}
      button={isOpen ? "Close" : about.passkeys ? "Change" : "Set up"} isOpen={isOpen}
      words="Log in without your password. Your fingerprint stays on your device, and Tracko never gets it."
      onToggle={() => { setIsOpen(!isOpen); if (!isOpen) load(); }}
    >
      <ul className="rows">
        {keys.map((key) => (
          <li key={key.id} className="row">
            <span><b>{key.name}</b> <span className="dim">since {sayMoment(key.made_at)}</span></span>
            <button type="button" className="chip" disabled={isBusy} aria-label={`Remove ${key.name}`} onClick={() => remove(key.id)}>Remove</button>
          </li>
        ))}
      </ul>
      {canUsePasskeys
        ? <button type="button" className="button" disabled={isBusy} onClick={add}>Add this device</button>
        : <p className="dim">This browser can&apos;t do it.</p>}
      <p className="dim small">It counts as both steps of the two-step login: your device, and your finger or face.</p>
      {message}
    </Line>
  );
}

// ---------- The app lock ----------

const TIMES = [[1, "1 minute"], [5, "5 minutes"], [15, "15 minutes"], [60, "1 hour"], [null, "Only when I lock it"]];

function AppLock({ about }) {
  const [isOpen, setIsOpen] = useState(false);
  const [pin, setPin] = useState("");
  const { run, isBusy, message } = useAction();
  const minutes = about.has_pin ? about.lock_minutes : 5;

  async function handleSubmit(event) {
    event.preventDefault();
    const answer = await run(() => sendSure("/pin", { pin, minutes }));
    if (!answer.error) setPin("");
  }

  return (
    <Line
      title="App lock" state={about.has_pin ? "On" : "Off"} button={isOpen ? "Close" : about.has_pin ? "Change" : "Set up"} isOpen={isOpen}
      words="Asks for a PIN when you were away. While it is locked, the server gives nothing either." onToggle={() => setIsOpen(!isOpen)}
    >
      <form className="form" onSubmit={handleSubmit}>
        <label className="medium">
          {about.has_pin ? "A new PIN" : "A PIN"}, 4 to 8 numbers
          <input
            type="password" required inputMode="numeric" pattern="[0-9]{4,8}" minLength={4} maxLength={8} autoComplete="off"
            title="4 to 8 numbers" value={pin} onChange={(event) => setPin(event.target.value)}
          />
        </label>
        <button className="button" disabled={isBusy}>{about.has_pin ? "Change the PIN" : "Turn it on"}</button>
      </form>
      {about.has_pin && (
        <>
          <fieldset className="setting">
            <legend className="dim small">Lock after</legend>
            <div className="chips">
              {TIMES.map(([value, words]) => (
                <button
                  key={words} type="button" className="chip" disabled={isBusy} aria-pressed={value === about.lock_minutes}
                  onClick={() => run(() => sendSure("/pin", { minutes: value }))}
                >
                  {words}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="buttons">
            <button type="button" className="button" onClick={lockNow}>Lock now</button>
            <button type="button" className="button" disabled={isBusy} onClick={() => run(() => sendSure("/pin/remove"))}>Turn it off</button>
          </div>
        </>
      )}
      {message}
    </Line>
  );
}

function HideScreen() {
  const isOn = usePreference("hideScreen");
  return (
    <Line
      title="Hide the screen" state={isOn ? "On" : "Off"} button={isOn ? "Turn off" : "Turn on"} isOpen={false}
      words="Covers Tracko while you are in another window or app. Only for this browser. A website can't block screenshots."
      onToggle={() => setPreference("hideScreen", !isOn)}
    />
  );
}

// ---------- Your devices, and what happened ----------

async function loadList(path, onList) {
  try {
    const res = await askBackend(path);
    if (res.ok) onList(await res.json());
  } catch {
    // The app already says that the backend is off
  }
}

function Devices() {
  const [logins, setLogins] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const { run, isBusy, message } = useAction();
  const load = () => loadList("/logins", setLogins);
  useEffect(() => {
    load();
  }, []);

  async function end(path, body, method) {
    await run(() => send(path, body, method));
    load();
  }

  return (
    <Line
      title="Your devices" state={logins.length ? `${logins.length} logged in` : ""} button={isOpen ? "Close" : "Show"} isOpen={isOpen}
      words="Every browser that is logged in. Don't know one? Log it out and change your password."
      onToggle={() => { setIsOpen(!isOpen); load(); }}
    >
      <ul className="rows">
        {logins.map((login) => (
          <li key={login.id} className="row">
            <span><b>{login.device}</b> <span className="dim">{login.is_this ? "This one" : `${sayMoment(login.used_at)}, from ${login.place}`}</span></span>
            {!login.is_this && (
              <button type="button" className="chip" disabled={isBusy} aria-label={`Log out ${login.device}`} onClick={() => end(`/logins/${login.id}`, {}, "DELETE")}>
                Log out
              </button>
            )}
          </li>
        ))}
      </ul>
      {logins.length > 1 && (
        <button type="button" className="button" disabled={isBusy} onClick={() => end("/logins/end-others")}>Log out all the others</button>
      )}
      {message}
    </Line>
  );
}

function Events() {
  const [events, setEvents] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Line
      title="What happened" button={isOpen ? "Close" : "Show"} isOpen={isOpen} words="Logins, wrong passwords and changes of the last 90 days."
      onToggle={() => { setIsOpen(!isOpen); loadList("/security-events", setEvents); }}
    >
      <ul className="rows">
        {events.map((event) => (
          <li key={event.id} className="row">
            <span><b>{event.words}</b> <span className="dim">{sayMoment(event.at)}, {event.device}, {event.place}</span></span>
          </li>
        ))}
      </ul>
    </Line>
  );
}

export default Security;
