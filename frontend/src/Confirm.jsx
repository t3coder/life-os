import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { answerWithPasskey, send, useAbout } from "./account.js";
import { closeConfirm, isAsking, listenToConfirm } from "./confirm.js";
import "./Confirm.css";

// The question "Show that it is you". It comes up when the backend wants it (sendSure in account.js)
function Confirm() {
  return useSyncExternalStore(listenToConfirm, isAsking) && <Question />;
}

function Question() {
  const about = useAbout();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const boxRef = useRef(null);
  const step = about?.two_step;

  useEffect(() => {
    const before = document.activeElement;
    boxRef.current.showModal(); // the page behind it can't be clicked, and Escape closes it
    return () => before?.focus({ preventScroll: true });
  }, []);

  async function run(question) {
    setIsBusy(true);
    setMessage("");
    const answer = await question();
    setIsBusy(false);
    if (answer.error) setMessage(answer.error);
    else closeConfirm(true);
  }

  function handleSubmit(event) {
    event.preventDefault();
    run(() => send("/confirm", { password, code }));
  }

  async function handleMail() {
    const answer = await send("/mail-code");
    setMessage(answer.error ?? `The code is on its way to ${about.email}.`);
  }

  return (
    <dialog
      ref={boxRef}
      className="confirm"
      aria-labelledby="confirm-title"
      onKeyDown={(event) => event.stopPropagation()} // or Escape would close Settings too
      onCancel={(event) => {
        event.preventDefault();
        closeConfirm(false);
      }}
    >
      <form className="confirm-form" onSubmit={handleSubmit}>
        <h3 id="confirm-title">Show that it is you</h3>
        <p className="dim">This changes something important. After this you have 10 minutes.</p>
        <label>
          Your password
          <input type="password" required autoFocus autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        {step && (
          <label>
            {step === "app" ? "The code in your app, or a backup code" : "The code from your email, or a backup code"}
            <input required autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value)} />
          </label>
        )}
        {message && <p className={message.startsWith("The code") ? "dim" : "error"} role="alert">{message}</p>}
        <div className="buttons">
          <button className="button main" disabled={isBusy}>{isBusy ? "One moment..." : "Go on"}</button>
          {about?.passkeys > 0 && (
            <button type="button" className="button" disabled={isBusy} onClick={() => run(() => answerWithPasskey("/passkey/confirm"))}>
              Use fingerprint or face
            </button>
          )}
          {step === "email" && <button type="button" className="button" disabled={isBusy} onClick={handleMail}>Send me a code</button>}
          <button type="button" className="button" onClick={() => closeConfirm(false)}>Cancel</button>
        </div>
      </form>
    </dialog>
  );
}

export default Confirm;
