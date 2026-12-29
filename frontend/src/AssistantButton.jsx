import { lazy, Suspense, useState } from "react";
import "./Assistant.css";
import PaiName from "./PaiName.jsx";

// The chat and the voice are a lot of code, so the browser only gets them when you open the chat
const Assistant = lazy(() => import("./Assistant.jsx"));

// The round AI button on every page. After the first click Assistant.jsx takes over, with the same button.
// color is the colour of the part that is open, or undefined on the home page
function AssistantButton({ color }) {
  const [isWanted, setIsWanted] = useState(false);
  const button = (
    <div className="assistant" style={{ "--part": color }}>
      <button
        type="button"
        className="assistant-button"
        aria-label="Ask pAI"
        aria-expanded={false}
        onClick={() => setIsWanted(true)}
      >
        <PaiName />
      </button>
    </div>
  );
  return isWanted ? <Suspense fallback={button}><Assistant color={color} /></Suspense> : button;
}

export default AssistantButton;
