// Turns the lists from the backend into the words and numbers you see for each part.
//
// Every function gives back the same shape:
//   label:    a few words about the big number, like "Protein left today"
//   big:      the big number itself, like "49 g"
//   sentence: one line with what it means, or what to do next
//   facts:    three smaller numbers, as [value, name]
//   short:    everything in a few words, for the labels and boxes on the home page
//   startedAt: only while the focus timer runs. Then Ticking.jsx shows the time that goes on
//
// These are plain functions. The same lists always give the same words, so they are easy to test

import {
  daysUntil, formatMinutes, formatShort, formatTime, formatTimer, getDay, getLastDays, sayDay,
} from "./dates.js";

const NOTHING = "–";

const sum = (items, field) => items.reduce((total, item) => total + (item[field] ?? 0), 0);
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const onDay = (items, day) => items.filter((item) => item.date === day);
const inLastWeek = (items, day) => {
  const week = getLastDays(7, day);
  return items.filter((item) => week.includes(item.date));
};

export const FOOTBALL = "Football"; // the only sport with matches and training

// "Football match" or "Badminton"
export function saySession({ sport, type }) {
  return sport === FOOTBALL && type !== "other" ? `${sport} ${type}` : sport;
}

// ---------- Small sums that the dashboards use too ----------

// Finished study sessions that started on this day, in minutes
export function getStudyMinutes(sessions, day) {
  const finished = sessions.filter((s) => s.ended_at && getDay(new Date(s.started_at)) === day);
  return sum(finished, "actual_minutes");
}

export function getSets(workouts, day) {
  return sum(onDay(workouts, day), "sets");
}

// sets x reps x weight, for all the exercises together
export function getKgLifted(workouts) {
  return workouts.reduce((total, w) => total + w.sets * w.reps * (w.weight_kg ?? 0), 0);
}

export function getTotal(items, field, day) {
  return sum(onDay(items, day), field);
}

// Everything that isn't done and has a date, soonest first. Late ones come before the rest
export function getDue(assignments) {
  return assignments
    .filter((a) => !a.done && a.due_date)
    .sort((a, b) => a.due_date.localeCompare(b.due_date));
}

function getNextExam(subjects, day) {
  return subjects
    .filter((s) => s.exam_date && daysUntil(s.exam_date, day) >= 0)
    .sort((a, b) => a.exam_date.localeCompare(b.exam_date))[0];
}

// ---------- One function for each part ----------

function getTodayWords({ tasks, assignments, sessions, meals, sleep }, day, now) {
  const top3 = onDay(tasks, day);
  const left = top3.filter((task) => !task.done);
  const next = getDue(assignments)[0];
  const nextWords = next ? ` ${next.title}: ${sayDueDay(next.due_date, day)}.` : "";

  let sentence = `Pick your top 3 for today.${nextWords}`;
  let short = "Pick your top 3";
  if (left.length > 0) {
    sentence = `${left.length} of your top 3 left. Start with: ${left[0].title}.`;
    short = `${left.length} of your top 3 left`;
  } else if (top3.length > 0) {
    sentence = `Your top 3 are done.${nextWords}`;
    short = "Your top 3 are done";
  }

  const lastNight = onDay(sleep, day)[0];
  return {
    label: "Right now",
    big: now.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
    sentence,
    facts: [
      [formatMinutes(getStudyMinutes(sessions, day)), "studied"],
      [`${Math.round(getTotal(meals, "protein_g", day))} g`, "protein"],
      [lastNight ? formatMinutes(lastNight.hours * 60) : NOTHING, "slept"],
    ],
    short,
  };
}

// "due tomorrow", "due in 3 days", "2 days late"
export function sayDueDay(dueDate, day) {
  const days = daysUntil(dueDate, day);
  if (days < 0) return `${count(-days, "day")} late`;
  return `due ${sayDay(dueDate, day).toLowerCase()}`;
}

function getStudyWords({ sessions, assignments, subjects, targets }, day, now) {
  const minutes = getStudyMinutes(sessions, day);
  const week = getLastDays(7, day).reduce((total, d) => total + getStudyMinutes(sessions, d), 0);
  const open = assignments.filter((a) => !a.done);
  const facts = [
    [formatMinutes(minutes), "today"],
    [formatMinutes(week), "last 7 days"],
    [open.length, open.length === 1 ? "assignment left" : "assignments left"],
  ];

  const running = sessions.find((s) => !s.ended_at);
  if (running) {
    const seconds = Math.max(0, Math.floor((now - new Date(running.started_at)) / 1000));
    return {
      label: `Focusing on ${running.subject}`,
      big: formatTimer(seconds),
      sentence: running.planned_minutes
        ? `You planned ${formatMinutes(running.planned_minutes)}. Open the timer to stop it.`
        : "The timer is running. Open it to stop it.",
      facts,
      short: `Focusing: ${formatTimer(seconds)}`,
      startedAt: running.started_at,
    };
  }

  let studied = `You've studied ${formatMinutes(minutes)} today.`;
  if (minutes === 0) studied = "Nothing studied yet today.";
  else if (targets.study_minutes) {
    studied = `You've studied ${formatMinutes(minutes)} of ${formatMinutes(targets.study_minutes)} today.`;
  }
  const next = getDue(assignments)[0];
  const sentence = next ? `${studied} ${next.title} is ${sayDueDay(next.due_date, day)}.` : studied;

  const exam = getNextExam(subjects, day);
  if (!exam) {
    const big = formatMinutes(minutes);
    return { label: "Studied today", big, sentence, facts, short: `${big} today` };
  }
  const days = daysUntil(exam.exam_date, day);
  return {
    label: `Until ${exam.name}, your next exam`,
    big: days === 0 ? "Today" : count(days, "day"),
    sentence,
    facts,
    short: `${exam.name} ${sayDay(exam.exam_date, day).toLowerCase()}`,
  };
}

// olderSets.heaviest_kg is the heaviest of all your sets, also the ones that are not in the list
function getGymWords({ workouts, olderSets }, day) {
  if (workouts.length === 0) {
    return {
      label: "No workouts yet",
      big: "Start",
      sentence: "Log your first exercise and it shows up here.",
      facts: [],
      short: "No workouts yet",
    };
  }

  // The list is newest first, so the first one is from the last day you trained
  const lastDay = workouts[0].date;
  const last = onDay(workouts, lastDay);
  const isToday = lastDay === day;
  const others = new Set(last.map((w) => w.exercise)).size - 1; // each exercise counts once
  const heaviest = Math.max(olderSets?.heaviest_kg ?? 0, ...workouts.map((w) => w.weight_kg ?? 0));
  const trainedDays = new Set(inLastWeek(workouts, day).map((w) => w.date)).size;

  // The oldest exercise of that day is the one you started with
  const first = last[last.length - 1].exercise;
  const names = others === 0 ? first : `${first} and ${others} more`;
  const sets = count(sum(last, "sets"), "set");
  return {
    label: isToday ? "Today's workout" : "Your last workout",
    big: isToday ? sets : sayDay(lastDay, day),
    sentence: isToday ? `${names}.` : `${names}, ${sets} in all.`,
    facts: [
      [`${Math.round(getKgLifted(last)).toLocaleString("en-IN")} kg`, isToday ? "lifted today" : "lifted that day"],
      [trainedDays, trainedDays === 1 ? "day this week" : "days this week"],
      [heaviest > 0 ? `${heaviest} kg` : NOTHING, "heaviest weight"],
    ],
    short: `${sets} ${sayDay(lastDay, day).toLowerCase()}`,
  };
}

// played is every session, and sports is the list of your sports
function getSportsWords({ played, sports }, day) {
  if (played.length === 0) {
    return {
      label: "No sport yet",
      big: "Start",
      sentence: "Log your first session and it shows up here.",
      facts: [],
      short: "No sport yet",
    };
  }

  const last = played[0];
  const week = inLastWeek(played, day);
  const calories = sum(week, "calories_burned");
  const when = sayDay(last.date, day).toLowerCase();
  const time = formatMinutes(sum(week, "minutes"));
  const [goals, assists] = [sum(week, "goals"), sum(week, "assists")];

  // Goals only show if you played a sport that has them
  const hasGoals = sports.some((sport) => sport.has_goals && week.some((session) => session.sport === sport.name));
  const facts = [[calories > 0 ? calories.toLocaleString("en-IN") : NOTHING, "calories, estimated"]];
  if (hasGoals) facts.push([goals, goals === 1 ? "goal" : "goals"], [assists, assists === 1 ? "assist" : "assists"]);
  else facts.push([week.length, week.length === 1 ? "session" : "sessions"]);
  return {
    label: week.length > 0 ? "Played in the last 7 days" : "Your last session",
    big: week.length > 0 ? time : sayDay(last.date, day),
    sentence: `Last time: ${saySession(last)}, ${formatMinutes(last.minutes)}, ${when}.`,
    facts,
    short: week.length > 0 ? `${time} in 7 days` : `Last time ${when}`,
  };
}

function getFoodWords({ meals, targets }, day) {
  const eaten = onDay(meals, day);
  const protein = Math.round(sum(eaten, "protein_g"));
  const calories = sum(eaten, "calories");
  const facts = [
    [calories.toLocaleString("en-IN"), "calories"],
    [`${protein} g`, "protein eaten"],
    [eaten.length, eaten.length === 1 ? "meal logged" : "meals logged"],
  ];

  if (!targets.protein_g) {
    return {
      label: "Protein today",
      big: `${protein} g`,
      sentence: eaten.length > 0 ? `Your last meal: ${eaten[0].description}.` : "Nothing logged yet today.",
      facts,
      short: `${protein} g protein today`,
    };
  }

  const left = targets.protein_g - protein;
  let sentence = `You had all ${targets.protein_g} g of your protein today.`;
  if (eaten.length === 0) sentence = "Nothing logged yet today.";
  else if (left > 0) sentence = `That's about ${count(Math.ceil(left / 18), "serving")} of paneer.`; // 18 g in 100 g
  return {
    label: left > 0 ? "Protein left today" : "Protein today",
    big: left > 0 ? `${left} g` : "Done",
    sentence,
    facts,
    short: left > 0 ? `${left} g protein left` : "Protein done",
  };
}

function getSleepWords({ sleep, targets }, day) {
  if (sleep.length === 0) {
    return {
      label: "No sleep logged yet",
      big: "Start",
      sentence: "Log last night and it shows up here.",
      facts: [],
      short: "No sleep logged yet",
    };
  }

  const last = sleep[0];
  const week = inLastWeek(sleep, day);
  const average = week.length > 0 ? sum(week, "hours") / week.length : null;
  const isLastNight = last.date === day;

  let sentence = isLastNight ? "" : "Last night isn't logged yet. ";
  sentence += `To bed at ${formatTime(last.bed_time)}, up at ${formatTime(last.wake_time)}.`;
  const short = targets.sleep_hours ? targets.sleep_hours - last.hours : 0;
  if (isLastNight && short > 0.05) sentence += ` ${formatMinutes(short * 60)} under your target.`;

  const slept = formatMinutes(last.hours * 60);
  return {
    label: isLastNight ? "Last night" : `Night of ${formatShort(last.date)}`,
    big: slept,
    sentence,
    facts: [
      [`${last.quality} / 5`, "how it felt"],
      [average ? formatMinutes(average * 60) : NOTHING, "average, last 7 nights"],
      [week.length, week.length === 1 ? "night logged" : "nights logged"],
    ],
    short: isLastNight ? `${slept} last night` : "Last night isn't logged",
  };
}

function getFunWords({ fun, subjects }, day) {
  const movies = fun.filter((item) => item.kind === "movie" && item.status === "done").length;
  const playing = fun.filter((item) => item.status === "playing").length;
  const waiting = fun.filter((item) => item.status === "want");
  const pick = pickFun(fun, "any", 600)[0];
  const exam = getNextExam(subjects, day);

  let sentence = "Add a movie or a game to get a pick.";
  if (pick) {
    sentence = `Try ${pick.item.title} next.`;
    const isSoon = exam && daysUntil(exam.exam_date, day) < 21;
    if (isSoon) sentence += ` ${exam.name} is ${sayDay(exam.exam_date, day).toLowerCase()}, so keep it to a break.`;
  }
  return {
    label: "Movies and games to go",
    big: String(waiting.length),
    sentence,
    facts: [
      [movies, movies === 1 ? "movie watched" : "movies watched"],
      [playing, playing === 1 ? "game on the go" : "games on the go"],
    ],
    short: `${waiting.length} on your list`,
  };
}

// ---------- What should I watch or play? ----------

// Gives points to everything that fits in your free time, and returns the best three with a reason.
// A mood gets points for every movie you rated 3 stars or more, and loses points for the bad ones
export function pickFun(items, kind, freeMinutes) {
  const moodPoints = {};
  for (const item of items) {
    if (!item.mood) continue;
    let points = 0;
    if (item.status === "done") points = (item.rating ?? 3) - 2;
    if (item.status === "playing") points = item.progress / 40;
    moodPoints[item.mood] = (moodPoints[item.mood] ?? 0) + points;
  }

  return items
    .filter((item) => item.status !== "done")
    .filter((item) => kind === "any" || item.kind === kind)
    .filter((item) => item.minutes <= freeMinutes)
    .map((item) => {
      const points = (moodPoints[item.mood] ?? 0) + (item.status === "playing" ? 0.5 : 0);
      return { item, points, reason: getReason(item, items) };
    })
    .sort((a, b) => b.points - a.points)
    .slice(0, 3);
}

function getReason(item, items) {
  if (item.status === "playing") return "You're already playing it";
  const liked = items
    .filter((other) => other !== item && other.mood && other.mood === item.mood && other.rating >= 3)
    .sort((a, b) => b.rating - a.rating)[0];
  if (liked) return `Because you like ${liked.title}`;
  return item.mood ? `Something ${item.mood}` : "Something new";
}

// ---------- All the parts together ----------

const WORDS = {
  today: getTodayWords,
  study: getStudyWords,
  gym: getGymWords,
  sports: getSportsWords,
  food: getFoodWords,
  sleep: getSleepWords,
  fun: getFunWords,
};

// What every part says until the lists are here
const WAITING = { label: "Loading", big: "...", sentence: "", facts: [], short: "Loading..." };
const OFFLINE = {
  label: "Not connected",
  big: "Offline",
  sentence: "Start the backend to see your numbers.",
  facts: [],
  short: "Not connected",
};

// Gives back { today: {...}, study: {...}, ... }. status is "loading", "offline" or "ready"
export function summarise(lists, now, status) {
  if (status !== "ready") {
    const words = status === "offline" ? OFFLINE : WAITING;
    return Object.fromEntries(Object.keys(WORDS).map((id) => [id, words]));
  }
  const day = getDay(now);
  return Object.fromEntries(Object.entries(WORDS).map(([id, getWords]) => [id, getWords(lists, day, now)]));
}
