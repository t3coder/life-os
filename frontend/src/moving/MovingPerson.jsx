import { useEffect, useRef } from "react";
import { Juggler } from "./Juggler.js";
import { Lifter } from "./Lifter.js";
import "./MovingPerson.css";

const ACTORS = { person: Juggler, woman: Lifter };

// The man or the woman on the login page, moving. The drawing is plain JavaScript (Actor.js), and React only
// creates it and cleans it up. isActive is true for the one you slide to.
// onCount gets the number of kicks or lifts, and onFail runs if the pictures don't load
function MovingPerson({ name, label, isActive, onCount, onFail }) {
  const boxRef = useRef(null);
  const actorRef = useRef(null);

  useEffect(() => {
    actorRef.current = new ACTORS[name](boxRef.current, { onCount, onFail });
    return () => actorRef.current.destroy();
  }, [name, onCount, onFail]);

  useEffect(() => {
    if (isActive) actorRef.current.begin?.();
  }, [isActive]);

  return <span ref={boxRef} className="moving-person" role="img" aria-label={label} />;
}

export default MovingPerson;
