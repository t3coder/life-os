// Small sums for the gym. Plain functions, so they are easy to test (gymSets.test.js).
//
// There are two kinds of gym data:
//   workouts: the older list, with one line for a whole exercise, like "Squat, 4 x 8, 60 kg"
//   sets:     one line for every set, from the "Start workout" card

const isSame = (a, b) => a.toLowerCase() === b.toLowerCase(); // "squat" is the same as "Squat"

// "10 x 20kg", or "10 reps" without a weight
export function describeSet({ reps, weight_kg }) {
  return weight_kg === null ? `${reps} reps` : `${reps} x ${weight_kg}kg`;
}

// The sets of one exercise on one day, in the order you did them
export function getSetsOf(sets, exercise, day) {
  return sets
    .filter((set) => set.workout_date === day && isSame(set.exercise, exercise))
    .sort((a, b) => a.set_number - b.set_number);
}

// What you did for this set the last time you trained this exercise, before "day".
// Gives back { reps, weight_kg }, or null if there is nothing to compare with
export function getLastSet(exercise, setNumber, day, sets, workouts) {
  const oldSets = sets.filter((s) => s.workout_date < day && isSame(s.exercise, exercise));
  const oldWorkouts = workouts.filter((w) => w.date < day && isSame(w.exercise, exercise));

  // Days are text like "2026-12-28", so sorting them also puts them in order of time
  const lastDay = [...oldSets.map((s) => s.workout_date), ...oldWorkouts.map((w) => w.date)].sort().at(-1);
  if (!lastDay) return null;

  const set = oldSets.find((s) => s.workout_date === lastDay && s.set_number === setNumber);
  if (set) return { reps: set.reps, weight_kg: set.weight_kg };

  // The older list says "4 sets of 8", so sets 1 to 4 were all the same
  const workout = oldWorkouts.find((w) => w.date === lastDay && w.sets >= setNumber);
  return workout ? { reps: workout.reps, weight_kg: workout.weight_kg } : null;
}

// Puts both kinds in one list, newest day first, so every chart and number counts them all.
// A single set looks like a workout with "sets: 1"
export function joinWorkouts(workouts, sets) {
  const fromSets = sets.map((set) => ({
    id: `set-${set.id}`,
    date: set.workout_date,
    exercise: set.exercise,
    sets: 1,
    reps: set.reps,
    weight_kg: set.weight_kg,
    notes: null,
    isSet: true,
    set, // the set itself, to remove it
  }));
  return [...fromSets, ...workouts].sort((a, b) => b.date.localeCompare(a.date));
}

// Every exercise you ever did, the newest first, and each name only once
export function getExerciseNames(workouts) {
  const names = [];
  for (const { exercise } of workouts) {
    if (!names.some((name) => isSame(name, exercise))) names.push(exercise);
  }
  return names;
}
