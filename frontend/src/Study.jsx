import Assignments from "./Assignments.jsx";
import { WeekCard } from "./Charts.jsx";
import { formatShortTime } from "./dates.js";
import FocusTimer from "./FocusTimer.jsx";
import News from "./News.jsx";
import Subjects from "./Subjects.jsx";
import { getStudyMinutes } from "./summary.js";

// The dashboard for studying
function Study({ now, lists }) {
  const { sessions, subjects, targets } = lists;
  return (
    <>
      <FocusTimer subjects={subjects} />
      <WeekCard
        className="card third"
        title="Study, last 7 days"
        now={now}
        getValue={(day) => getStudyMinutes(sessions, day)}
        format={formatShortTime}
        target={targets.study_minutes}
      />
      <Subjects now={now} />
      <Assignments now={now} subjects={subjects} />
      <News />
    </>
  );
}

export default Study;
