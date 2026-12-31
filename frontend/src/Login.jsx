import { useEffect, useState } from "react";
import { logIn, logInWithPasskey, send, sendSecondStep, signUp, tryDemo } from "./account.js";
import { API, NO_BACKEND } from "./api.js";
import Logo from "./Logo.jsx";
import { canUsePasskeys } from "./passkey.js";
import Showcase from "./Showcase.jsx";
import { useBackend } from "./useBackend.js";
import "./Login.css";

// The first page if nobody is logged in: log in, make an account, or try the demo.
// mode is what you see: "log-in", "sign-up", "app" or "email" (the second step), or "forgot"
function Login() {
  const [mode, setMode] = useState("log-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(""); // "", "form", "demo" or "passkey"
  const isBackendThere = useBackend();
  const isNew = mode === "sign-up";
  const isSecondStep = mode === "app" || mode === "email";

  function go(next) {
    setMode(next);
    setError("");
    setNote("");
  }

  // If it works, the page loads again and the app opens
  async function run(what, enter) {
    setBusy(what);
    setError("");
    setNote("");
    const answer = await enter();
    if (answer.step) go(answer.step);
    else if (!answer.error) return;
    setError(answer.error ?? "");
    setBusy("");
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (isSecondStep) run("form", () => sendSecondStep(code));
    else run("form", () => (isNew ? signUp(email, password, name) : logIn(email, password)));
  }

  return (
    <main className="login">
      <Showcase />
      <div className="login-side">
        <header>
          <h1><Logo /> Tracko</h1>
          <p className="dim">Your day in one place: study, gym, sports, food, sleep and fun.</p>
        </header>
        {!isBackendThere && <p className="login-notice" role="status">{NO_BACKEND}</p>}

        {mode === "forgot" ? <Forgot email={email} onEmail={setEmail} onBack={() => go("log-in")} /> : (
          <form className="login-form" onSubmit={handleSubmit}>
            {isNew && (
              <label>
                Name on the shirt, optional
                <input value={name} maxLength={12} autoComplete="given-name" onChange={(event) => setName(event.target.value)} />
              </label>
            )}
            {!isSecondStep && (
              <>
                <label>
                  Email
                  <input type="email" required autoComplete="username" maxLength={200} value={email} onChange={(event) => setEmail(event.target.value)} />
                </label>
                <label>
                  Password
                  <input
                    type="password" required minLength={isNew ? 10 : undefined} maxLength={200}
                    autoComplete={isNew ? "new-password" : "current-password"}
                    value={password} onChange={(event) => setPassword(event.target.value)}
                  />
                  {isNew && <span className="small">At least 10 letters. A few words after each other are strong and easy to remember.</span>}
                </label>
              </>
            )}
            {isSecondStep && (
              <label>
                {mode === "app" ? "The code in your authenticator app" : `The code we sent to ${email}`}
                <input required autoFocus autoComplete="one-time-code" maxLength={20} value={code} onChange={(event) => setCode(event.target.value)} />
                <span className="small">Don&apos;t have it? A backup code works too.</span>
              </label>
            )}
            {error && <p className="error" role="alert">{error}</p>}
            {note && <p role="status">{note}</p>}
            <button className="button main" disabled={busy !== ""}>
              {busy === "form" ? "One moment..." : isNew ? "Make my account" : isSecondStep ? "Go on" : "Log in"}
            </button>
          </form>
        )}

        <div className="login-links">
          {mode === "log-in" && (
            <>
              <button type="button" onClick={() => go("sign-up")}>I&apos;m new here</button>
              <button type="button" onClick={() => go("forgot")}>Forgot password?</button>
              {canUsePasskeys && (
                <button type="button" disabled={busy !== ""} onClick={() => run("passkey", logInWithPasskey)}>Use fingerprint or face</button>
              )}
            </>
          )}
          {mode === "email" && (
            <button type="button" onClick={async () => setNote((await send("/mail-code")).error ?? "A new code is on its way.")}>Send a new code</button>
          )}
          {isNew && <button type="button" onClick={() => go("log-in")}>I have an account</button>}
          {isSecondStep && <button type="button" onClick={() => go("log-in")}>Go back</button>}
        </div>

        {(mode === "log-in" || isNew) && (
          <div className="login-demo">
            <button type="button" className="button" disabled={busy !== ""} onClick={() => run("demo", tryDemo)}>
              {busy === "demo" ? "Making your demo..." : "Try the demo"}
            </button>
            <p className="dim small">No account needed. It has made-up data and is deleted after a day.</p>
          </div>
        )}
      </div>
    </main>
  );
}

// Sends a link by email. It never says if there is an account with that address
function Forgot({ email, onEmail, onBack }) {
  const [canMail, setCanMail] = useState(true);
  const [error, setError] = useState("");
  const [state, setState] = useState("ready"); // "ready", "busy" or "sent"

  useEffect(() => {
    fetch(`${API}/options`).then((res) => res.json()).then((answer) => setCanMail(answer.mail), () => {});
  }, []);

  async function handleSubmit(event) {
    event.preventDefault();
    setState("busy");
    const answer = await send("/forgot-password", { email });
    setError(answer.error ?? "");
    setState(answer.error ? "ready" : "sent");
  }

  return (
    <form className="login-form" onSubmit={handleSubmit}>
      {state === "sent" ? (
        <p role="status">If there is an account with that email, the link is on its way. It works for 30 minutes.</p>
      ) : canMail ? (
        <>
          <label>
            Your email
            <input type="email" required autoComplete="username" maxLength={200} value={email} onChange={(event) => onEmail(event.target.value)} />
            <span className="small">You get a link to choose a new password.</span>
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="button main" disabled={state === "busy"}>Send me the link</button>
        </>
      ) : (
        <p>This Tracko can&apos;t send emails yet. Ask the person who runs it for a new password.</p>
      )}
      <button type="button" className="button" onClick={onBack}>Go back</button>
    </form>
  );
}

export default Login;
