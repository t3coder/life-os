import { useState } from "react";
import { account, deleteAccount, loadAbout, logOut, send, sendSure, useAbout } from "./account.js";

const WORD = "DELETE"; // the backend checks the same word (backend/account_routes.py)

// Your account in Settings: log out, a new email or password, or delete everything
function AccountCard() {
  const about = useAbout();
  const [open, setOpen] = useState(""); // "", "email", "password" or "delete"
  const [message, setMessage] = useState("");

  function toggle(name) {
    setOpen(open === name ? "" : name);
    setMessage("");
  }

  function finish(words) {
    setOpen("");
    setMessage(words);
    loadAbout();
  }

  const openers = [["email", "Change email"], ["password", "Change password"], ["delete", "Delete account"]];
  return (
    <section className="card full">
      <h3>Account</h3>
      <p>
        {account.is_demo ? "This is a demo with made-up data. It is deleted after a day." : `Logged in as ${about?.email ?? account.email}`}
      </p>
      {about?.can_mail && !about.email_ok && !about.is_demo && <CheckEmail />}
      <div className="buttons">
        <button type="button" className="button" onClick={logOut}>{account.is_demo ? "Leave the demo" : "Log out"}</button>
        {!account.is_demo && openers.map(([name, words]) => (
          <button key={name} type="button" className="button" aria-expanded={open === name} onClick={() => toggle(name)}>{words}</button>
        ))}
      </div>
      {message && <p role="status">{message}</p>}
      {open === "email" && (
        <OneBox
          key="email" label="Your new email" type="email" autoComplete="email" button="Save the new email"
          onSend={(email) => sendSure("/email", { email })}
          onDone={(answer) => finish(answer.sent ? "We sent a link to your new email. It changes when you click that." : "Your email is changed.")}
        />
      )}
      {open === "password" && (
        <OneBox
          key="password" label="Your new password, at least 10 letters" type="password" minLength={10} autoComplete="new-password" button="Save the new password"
          onSend={(password) => sendSure("/password", { password })}
          onDone={() => finish("Your password is changed. Other devices are logged out.")}
        />
      )}
      {open === "delete" && (
        <>
          <p>This deletes your account and everything you saved, for ever. Export a backup first if you want to keep it.</p>
          <OneBox
            key="delete" label={`Type ${WORD} to delete everything`} pattern={WORD} autoComplete="off" button="Delete everything" isDanger
            onSend={deleteAccount}
          />
        </>
      )}
    </section>
  );
}

// You made the account, and didn't click the link in the email yet
function CheckEmail() {
  const [words, setWords] = useState("");
  async function handleClick() {
    const answer = await send("/email/again");
    setWords(answer.error ?? "The link is on its way.");
  }
  return (
    <p className="dim">
      We sent you a link to check this email address.{" "}
      {words || <button type="button" className="link" onClick={handleClick}>Send it again</button>}
    </p>
  );
}

// One box and a button. Other props go to the box
function OneBox({ label, button, isDanger, onSend, onDone, ...box }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setIsBusy(true);
    setError("");
    const answer = await onSend(text);
    setIsBusy(false);
    setError(answer.error ?? "");
    if (!answer.error) onDone?.(answer);
  }

  return (
    <form className="form" onSubmit={handleSubmit}>
      <label className="wide">
        {label}
        <input required maxLength={200} value={text} onChange={(event) => setText(event.target.value)} {...box} />
      </label>
      <button className={isDanger ? "button danger" : "button"} disabled={isBusy}>{button}</button>
      {error && <p className="error whole-line" role="alert">{error}</p>}
    </form>
  );
}

export default AccountCard;
