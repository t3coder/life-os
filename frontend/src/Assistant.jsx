import { useEffect, useEffectEvent, useRef, useState } from "react";
import { askAssistant, undoItem, writeDown } from "./assistant.js";
import PaiName from "./PaiName.jsx";
import MicrophonePicker from "./MicrophonePicker.jsx";
import { getPreference, setPreference, usePreference } from "./preferences.js";
import { startRecording } from "./recorder.js";
import { speak, stopSpeaking } from "./speech.js";

const EXAMPLES = ["I ate 100g rice", "Did 3 sets of 10 push ups", "What should I do now?"];
const TIME_TO_FIX = 1500; // your spoken words stand in the box this long before they are sent
const NOT_CLEAR = "I didn't catch that, say it again.";

// The round AI button on every page, and the chat that it opens. AssistantButton.jsx loads this at the first click.
// color is the colour of the part that is open, or undefined on the home page
function Assistant({ color }) {
  const [isOpen, setIsOpen] = useState(true);

  // The chat stays here while you go to other pages. A refresh empties it.
  // One message is { role, text, added }. role is "user" or "assistant", the same words that Groq uses
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  // "ready", "starting" (the mic goes on), "recording", "writing" (your voice becomes text),
  // "checking" (you can still fix that text) or "thinking" (the AI makes a reply)
  const [stage, setStage] = useState("ready");
  const [seconds, setSeconds] = useState(0); // how long you have been recording
  const aloud = usePreference("readAloud");
  const [error, setError] = useState("");

  const buttonRef = useRef(null);
  const inputRef = useRef(null);
  const endRef = useRef(null);
  const isOpenRef = useRef(true); // the same as isOpen, for code that runs a few seconds later
  const recordingRef = useRef(null); // the recording that is busy now
  const sendTimerRef = useRef(null); // sends the text that you said, after TIME_TO_FIX
  const isSpokenRef = useRef(false); // true if the text in the box came from the mic

  function open() {
    isOpenRef.current = true;
    setIsOpen(true);
  }

  // The text that you said stays in the box, and is only sent when you tap Send
  function keepText() {
    clearTimeout(sendTimerRef.current);
    setStage((now) => (now === "checking" ? "ready" : now));
  }

  function close() {
    isOpenRef.current = false;
    setIsOpen(false);
    stopSpeaking();
    if (recordingRef.current) {
      recordingRef.current.cancel(); // throw the recording away
      recordingRef.current = null;
      setStage("ready");
    }
    keepText();
    buttonRef.current.focus();
  }

  // Escape closes the chat. "true" means that this hears the key before the rest of the app does,
  // because there Escape goes to the home page
  const handleEscape = useEffectEvent(close);
  useEffect(() => {
    if (!isOpen) return;
    function handleKey(event) {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      handleEscape();
    }
    window.addEventListener("keydown", handleKey, true);
    return () => window.removeEventListener("keydown", handleKey, true);
  }, [isOpen]);

  // With a mouse you can type straight away. On a phone the keyboard would cover the examples
  useEffect(() => {
    if (isOpen && window.matchMedia("(pointer: fine)").matches) inputRef.current.focus();
  }, [isOpen]);

  // Keep the newest message in view
  useEffect(() => {
    if (isOpen) endRef.current.scrollIntoView({ block: "end" });
  }, [isOpen, messages, stage, error]);

  function handleSend(message) {
    if ((stage !== "ready" && stage !== "checking") || !message) return; // one at a time
    clearTimeout(sendTimerRef.current);
    stopSpeaking();
    sendMessage(message, isSpokenRef.current);
  }

  // isSpoken is true if you used the mic. Then the reply is read aloud
  async function sendMessage(message, isSpoken) {
    isSpokenRef.current = false;
    setText("");
    setStage("thinking");
    setError("");
    const question = { role: "user", text: message };
    setMessages([...messages, question]);

    const answer = await askAssistant(message, messages, isSpoken);
    if (answer.error) {
      // Put the message back in the box, so you can send it again
      setMessages(messages);
      setText((typed) => typed || message);
      isSpokenRef.current = isSpoken;
      setError(answer.error);
    } else {
      const reply = { role: "assistant", text: answer.reply, added: answer.added };
      setMessages([...messages, question, reply]);
      if (isSpoken && isOpenRef.current && getPreference("readAloud")) speak(answer.reply);
    }
    setStage("ready");
  }

  // The mic button: the first tap starts, and the second one stops
  async function handleMic() {
    stopSpeaking(); // or the mic would hear it
    if (stage === "recording") {
      recordingRef.current?.stop();
      return;
    }
    if (stage !== "ready") return;

    setError("");
    setSeconds(0);
    setStage("starting");
    try {
      // The browser can ask you for permission first, and that can take a while
      const recording = await startRecording({ onSeconds: setSeconds, onDone: handleRecording });
      if (isOpenRef.current) {
        recordingRef.current = recording;
        setStage("recording"); // only now, because now it really hears you
      } else {
        recording.cancel(); // you closed the chat in the meantime
        setStage("ready");
      }
    } catch (problem) {
      setError(problem.message);
      setStage("ready");
    }
  }

  // sound is null if you said nothing, or if it was too short
  async function handleRecording(sound) {
    recordingRef.current = null;
    if (sound) setStage("writing");
    const answer = sound ? await writeDown(sound) : { text: "" };
    if (!answer.text) {
      setError(answer.error ?? NOT_CLEAR);
      if (!answer.error && isOpenRef.current && getPreference("readAloud")) speak(NOT_CLEAR);
      setStage("ready");
      return;
    }

    // Did you type something before you used the mic? Then the new words come after it, and you send it yourself
    const typed = inputRef.current?.value.trim() ?? "";
    const message = `${typed} ${answer.text}`.trim().slice(0, 1000);
    isSpokenRef.current = true;
    setText(message);
    if (typed || !isOpenRef.current) {
      setStage("ready");
      return;
    }
    setStage("checking");
    sendTimerRef.current = setTimeout(() => sendMessage(message, true), TIME_TO_FIX);
  }

  function toggleAloud() {
    if (aloud) stopSpeaking();
    setPreference("readAloud", !aloud);
  }

  function handleSubmit(event) {
    event.preventDefault(); // stop the browser from reloading the page
    handleSend(text.trim());
  }

  return (
    <div className="assistant" style={{ "--part": color }}>
      <button
        ref={buttonRef}
        type="button"
        className="assistant-button"
        aria-label="Ask pAI"
        aria-expanded={isOpen}
        onClick={open}
      >
        <PaiName />
      </button>

      {isOpen && (
        // The arrow keys move between the parts of the app, but not while you are in the chat
        <section className="assistant-panel" aria-label="pAI" onKeyDown={(event) => event.stopPropagation()}>
          <header className="card-head">
            <h3 aria-label="pAI"><PaiName /></h3>
            <button
              type="button"
              className="quiet-button icon-button"
              aria-label="Read replies aloud"
              aria-pressed={aloud}
              title={aloud ? "Replies to your voice are read aloud" : "Replies are not read aloud"}
              onClick={toggleAloud}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 9.5v5h3.5L12 18.5V5.5L7.5 9.5z" />
                <path d={aloud ? "M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" : "M16 9.5l5 5M21 9.5l-5 5"} />
              </svg>
            </button>
            <button type="button" className="quiet-button" onClick={close}>Close</button>
          </header>

          <div className="assistant-messages" role="log">
            {messages.length === 0 && (
              <div className="quick">
                <p className="dim">Tell me what you did, and I&apos;ll log it. Or ask about your day.</p>
                {EXAMPLES.map((example) => (
                  <button key={example} type="button" className="chip" onClick={() => handleSend(example)}>
                    {example}
                  </button>
                ))}
              </div>
            )}
            {messages.map((message, i) => (
              <div key={i} className={`assistant-message ${message.role}`}>
                <p>{message.text}</p>
                {message.added?.map((item) => <AddedItem key={`${item.type}-${item.id}`} item={item} />)}
              </div>
            ))}
            {stage === "starting" && <p className="dim">Starting the mic...</p>}
            {stage === "recording" && <p className="dim">Listening...</p>}
            {stage === "writing" && <p className="dim">Writing it down...</p>}
            {stage === "checking" && <p className="dim">Sending this. Tap the text to fix it first.</p>}
            {stage === "thinking" && <p className="dim">Thinking...</p>}
            {error && <p className="error" role="alert">{error}</p>}
            <div ref={endRef} />
          </div>

          <form className="one-line" onSubmit={handleSubmit}>
            <input
              ref={inputRef}
              aria-label="Message"
              placeholder="Type a message"
              maxLength="1000"
              autoComplete="off"
              value={text}
              onChange={(e) => {
                keepText();
                if (!e.target.value) isSpokenRef.current = false; // you start again, by typing
                setText(e.target.value);
              }}
              // A tap or a key means that you want to fix it. Enter sends it right away
              onPointerDown={keepText}
              onFocus={keepText}
              onKeyDown={(e) => e.key !== "Enter" && keepText()}
            />
            <button
              type="button"
              className={stage === "recording" ? "quiet-button icon-button recording" : "quiet-button icon-button"}
              aria-label={stage === "recording" ? "Stop recording" : "Speak"}
              disabled={stage !== "ready" && stage !== "recording"}
              onClick={handleMic}
            >
              {stage === "recording" ? `${seconds} s` : (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 3.5a2.8 2.8 0 0 0-2.8 2.8v5a2.8 2.8 0 0 0 5.6 0v-5A2.8 2.8 0 0 0 12 3.5zM6 11.3a6 6 0 0 0 12 0M12 17.3v3.2" />
                </svg>
              )}
            </button>
            <button type="submit" className="button main" disabled={(stage !== "ready" && stage !== "checking") || !text.trim()}>Send</button>
          </form>
          <MicrophonePicker disabled={stage === "starting" || stage === "recording"} />
        </section>
      )}
    </div>
  );
}

// One thing that was saved, with a button to take it back
function AddedItem({ item }) {
  const [state, setState] = useState("added"); // "added", "busy", "undone" or "failed"

  async function handleUndo() {
    setState("busy");
    setState((await undoItem(item)) ? "undone" : "failed");
  }

  return (
    <div className="assistant-added">
      <span className={state === "undone" ? "dim undone" : undefined}>{item.label}</span>
      {state === "undone"
        ? <span className="dim">Undone</span>
        : (
          <button type="button" aria-label={`Undo ${item.label}`} disabled={state === "busy"} onClick={handleUndo}>
            {state === "failed" ? "Try again" : "Undo"}
          </button>
        )}
      {state === "failed" && <small className="error" role="alert">Could not undo that.</small>}
    </div>
  );
}

export default Assistant;
