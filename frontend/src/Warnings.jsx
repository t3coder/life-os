import { useState } from "react";
import { send, useAbout } from "./account.js";
import { sayMoment } from "./dates.js";

// Something important happened with your account, like a login on a new device. You see it once
function Warnings({ onLook }) {
  const warnings = useAbout()?.warnings ?? [];
  const [isClosed, setIsClosed] = useState(false);
  if (warnings.length === 0 || isClosed) return null;

  function close() {
    setIsClosed(true);
    send("/security-events/seen");
  }

  return (
    <div className="offline" role="alert">
      <span>
        {warnings.map((one) => (
          <span key={one.at + one.words} className="warning-line">{one.words}: {one.device}, {sayMoment(one.at)}.</span>
        ))}
        Was that you?
      </span>
      <div className="buttons">
        <button type="button" className="button" onClick={close}>Yes, it was me</button>
        <button type="button" className="button" onClick={() => { close(); onLook(); }}>Check my devices</button>
      </div>
    </div>
  );
}

export default Warnings;
