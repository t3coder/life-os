import { useEffect, useRef } from "react";
import { Spinner } from "./Spinner.js";
import "./Object3D.css";

// Shows a 3D object that you can turn with your finger or mouse.
// Example: <Object3D name="ball" label="A football" />
function Object3D({ name, label, upright = false }) {
  const boxRef = useRef(null);

  // The drawing itself is plain JavaScript (Spinner.js). React only creates it and cleans it up
  useEffect(() => {
    const box = boxRef.current;
    const spinner = new Spinner(box, { name, upright });

    // Only draw it while it is on the screen, to save battery
    const watcher = new IntersectionObserver(([entry]) => {
      spinner.visible = entry.isIntersecting;
      if (entry.isIntersecting) spinner.photos.loadRing();
    });
    watcher.observe(box);

    return () => {
      watcher.disconnect();
      spinner.destroy();
    };
  }, [name, upright]);

  // With a label it is a picture. Without one it is decoration, so screen readers skip it
  const forScreenReaders = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  return <span ref={boxRef} className="object3d" {...forScreenReaders} />;
}

export default Object3D;
