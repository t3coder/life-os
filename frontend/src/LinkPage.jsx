import { useEffect, useState } from "react";
import { account, loadAbout, send } from "./account.js";
import Logo from "./Logo.jsx";
import "./Login.css";

const goOn = () => window.location.replace(window.location.pathname);

// The page behind a link in an email. The secret part of the link is after the #, and browsers never send that
// to a server or to the next website. It also leaves the address bar straight away
function LinkPage({ kind, secret }) {
  useEffect(() => window.history.replaceState(null, "", window.location.pathname), []);
  return (
    <main className="login link-page">
      <div className="login-side">
        <h1><Logo /> Tracko</h1>
        {kind === "new-password" ? <NewPassword secret={secret} /> : <CheckEmail secret={secret} />}
      </div>
    </main>
  );
}

function NewPassword({ secret }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [state, setState] = useState("ready"); // "ready", "busy" or "done"

  async function handleSubmit(event) {
    event.preventDefault();
    setState("busy");
    const answer = await send("/new-password", { key: secret, password });
    setError(answer.error ?? "");
    setState(answer.error ? "ready" : "done");
  }

  if (state === "done") {
    return (
      <>
        <p role="status">Your new password is saved, and every device is logged out.</p>
        <button type="button" className="button main" onClick={goOn}>Log in</button>
      </>
    );
  }
  return (
    <form className="login-form" onSubmit={handleSubmit}>
      <label>
        Your new password
        <input type="password" required autoFocus minLength={10} maxLength={200} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
        <span className="small">At least 10 letters. A few words after each other are strong and easy to remember.</span>
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button main" disabled={state === "busy"}>Save it</button>
    </form>
  );
}

function CheckEmail({ secret }) {
  const [message, setMessage] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  // Only after a click. Some mail programs open every link by themselves, and the link works once
  async function handleClick() {
    setIsBusy(true);
    const answer = await send("/check-email", { key: secret });
    if (!answer.error && account) await loadAbout();
    setMessage(answer.error ?? "Thanks, that is your email address.");
  }

  if (message) {
    return (
      <>
        <p role="status">{message}</p>
        <button type="button" className="button main" onClick={goOn}>Open Tracko</button>
      </>
    );
  }
  return (
    <>
      <p>Is this your email address?</p>
      <button type="button" className="button main" disabled={isBusy} onClick={handleClick}>Yes, it is mine</button>
    </>
  );
}

export default LinkPage;
