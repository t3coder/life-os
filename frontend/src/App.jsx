import { useEffect, useState } from "react";
import Assignments from "./Assignments.jsx";
import FocusTimer from "./FocusTimer.jsx";
import News from "./News.jsx";

function App() {
  const [status, setStatus] = useState("checking...");

  useEffect(() => {
    fetch("http://127.0.0.1:8001/db-check")
      .then((res) => res.json())
      .then((data) => setStatus(data.database))
      .catch(() => setStatus("not connected"));
  }, []);

  return (
    <>
      <h1>Backend: {status}</h1>
      <FocusTimer />
      <Assignments />
      <News />
    </>
  );
}

export default App;