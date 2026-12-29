import { useSyncExternalStore } from "react";
import { getToast, hideToast, listenToToast } from "./toast.js";

function Toast() {
  const toast = useSyncExternalStore(listenToToast, getToast);

  function handleUndo() {
    toast.undo();
    hideToast();
  }

  // role="status" makes screen readers say the message out loud
  return (
    <div className="toast-area" role="status">
      {toast && (
        <p className="toast">
          <span>{toast.text}</span>
          {toast.undo && <button type="button" onClick={handleUndo}>Undo</button>}
        </p>
      )}
    </div>
  );
}

export default Toast;
