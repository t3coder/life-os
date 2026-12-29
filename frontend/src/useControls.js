import { useEffect, useRef } from "react";
import { PARTS } from "./parts.js";

// Moving between the parts with the keyboard, the mouse wheel, or a swipe on a phone.
// It gives back three functions that PartPage puts on its page
export function useControls({ part, isCovered, stageRef, onOpen, onHome }) {
  // Up is the part before this one, and down is the next one. Up from the first part goes home
  function move(direction) {
    if (stageRef.current.isBusy) return;
    const next = PARTS.indexOf(part) + direction;
    if (next < 0) onHome();
    else if (PARTS[next]) onOpen(PARTS[next]);
  }

  // The keyboard: arrows move around and Escape goes home
  useEffect(() => {
    if (!part || isCovered) return;
    function handleKey(event) {
      if (event.target.matches("input, select, textarea")) {
        if (event.key === "Escape") event.target.blur(); // stop typing, but stay here
        return;
      }
      if (event.key === "Escape") return onHome();
      const stage = stageRef.current;
      const slide = stage.slideNumber;
      if (event.key === "ArrowRight") stage.slide(Math.min(2, slide + 1));
      else if (event.key === "ArrowLeft") stage.slide(Math.max(0, slide - 1));
      else if (event.key === "ArrowDown" && slide === 0) move(1);
      else if (event.key === "ArrowUp" && slide === 0) move(-1);
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }); // no [] here on purpose: it runs after every render, so it always knows the newest "part"

  // The mouse wheel. Small moves add up, so a trackpad works too
  const wheelRef = useRef({ total: 0, time: 0 });
  function handleWheel(event) {
    const isSideways = Math.abs(event.deltaY) <= Math.abs(event.deltaX);
    if (stageRef.current.slideNumber > 0 || isSideways) return;
    const wheel = wheelRef.current;
    if (event.timeStamp - wheel.time > 220) wheel.total = 0; // a new movement
    wheel.time = event.timeStamp;
    if (stageRef.current.isBusy) return;
    wheel.total += event.deltaY;
    if (Math.abs(wheel.total) > 55) {
      const direction = Math.sign(wheel.total);
      wheel.total = 0;
      move(direction);
    }
  }

  // A swipe up or down on a phone, but not on the object, because that turns it
  const touchRef = useRef(null);
  function handleTouchStart(event) {
    const canSwipe = stageRef.current.slideNumber === 0 && !event.target.closest(".big-object");
    touchRef.current = canSwipe ? event.touches[0] : null;
  }
  function handleTouchEnd(event) {
    const start = touchRef.current;
    if (!start) return;
    touchRef.current = null;
    const end = event.changedTouches[0];
    const up = start.clientY - end.clientY;
    const sideways = Math.abs(start.clientX - end.clientX);
    if (Math.abs(up) > 56 && Math.abs(up) > sideways * 1.4) move(Math.sign(up));
  }

  return { handleWheel, handleTouchStart, handleTouchEnd };
}
