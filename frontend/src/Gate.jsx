import { useEffect, useState } from "react";
import { account, answerWithPasskey, loadAbout, logOut, openAgain, send } from "./account.js";
import App from "./App.jsx";
import Logo from "./Logo.jsx";
import { canUsePasskeys } from "./passkey.js";
import "./Gate.css";

// For people with an app lock. It first asks the backend if the app is locked, and only then opens it.
// The backend gives nothing to a locked app, so this page is not the real lock. It is only the way to open it
function Gate() {
  const [state, setState] = useState(account.is_locked ? "locked" : "asking"); // or "open"
  const [hasPasskey, setHasPasskey] = useState(false);

  useEffect(() => {
    loadAbout().then((about) => {
      if (about?.is_locked === false && account.is_locked) openAgain(); // it was opened in another tab
      else setState(about?.is_locked || (!about && account.is_locked) ? "locked" : "open");
      setHasPasskey(about?.passkeys > 0);
    });
  }, []);

  if (state === "open") return <App />;
  return (
    <main className="gate">
      <Logo />
      {state === "locked" && <Unlock hasPasskey={hasPasskey} />}
    </main>
  );
}

function Unlock({ hasPasskey }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  async function run(question) {
    setIsBusy(true);
    setError("");
    const answer = await question();
    if (!answer.error) return openAgain();
    setIsBusy(false);
    setPin("");
    setError(answer.error);
  }

  function handleSubmit(event) {
    event.preventDefault();
    run(() => send("/unlock", { pin }));
  }

  return (
    <form className="gate-form" onSubmit={handleSubmit}>
      <h1>Tracko is locked</h1>
      <label>
        <span className="sr-only">Your PIN</span>
        <input
          type="password" inputMode="numeric" pattern="[0-9]*" autoComplete="off" autoFocus required maxLength={8}
          placeholder="PIN" value={pin} onChange={(event) => setPin(event.target.value)}
        />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button main" disabled={isBusy}>Open</button>
      {hasPasskey && canUsePasskeys && (
        <button type="button" className="button" disabled={isBusy} onClick={() => run(() => answerWithPasskey("/passkey/unlock"))}>
          Use fingerprint or face
        </button>
      )}
      <button type="button" className="gate-out" onClick={logOut}>Log out</button>
    </form>
  );
}

export default Gate;
