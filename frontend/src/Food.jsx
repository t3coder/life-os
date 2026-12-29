import { useEffect, useState } from "react";
import { API } from "./api.js";
import { Meter, WeekCard } from "./Charts.jsx";
import { formatDate, getDay } from "./dates.js";
import { lookUpFood } from "./foodLookup.js";
import LongList from "./LongList.jsx";
import RemoveButton from "./RemoveButton.jsx";
import { getTotal } from "./summary.js";
import { useLog } from "./useLog.js";
import { useTargets } from "./useTargets.js";

const MEALS = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };

// Which meal is it now? Used as the first choice in the form
function guessMeal(now) {
  const hour = now.getHours();
  if (hour < 11) return "breakfast";
  if (hour < 16) return "lunch";
  if (hour < 19) return "snack";
  return "dinner";
}

// "420 cal, 28 g protein". A number you didn't fill in is left out
function describe(meal) {
  const parts = [];
  if (meal.calories !== null) parts.push(`${meal.calories} cal`);
  if (meal.protein_g !== null) parts.push(`${meal.protein_g} g protein`);
  return parts.join(", ");
}

function Food({ now }) {
  const { items, loading, saving, error, addItem, removeItem } = useLog(`${API}/meals`);
  const { targets } = useTargets();
  const today = getDay(now);

  // What is typed in the form
  const [date, setDate] = useState(null); // null means today
  const [mealType, setMealType] = useState(null); // null means: guess it from the time
  const [description, setDescription] = useState("");
  const [calories, setCalories] = useState(null); // null means: use the number that was looked up
  const [protein, setProtein] = useState(null);

  const [waiting, setWaiting] = useState(false); // true while Log waits for the numbers

  // What was found for the text, like { text: "100g rice", calories: 130, protein_g: 2.5, items: [...] }
  const [found, setFound] = useState(null);
  const text = description.trim();
  const answer = found?.text === text ? found : null; // an answer for an older text doesn't count
  const needsLookup = text.length >= 3 && (calories === null || protein === null);

  // Look it up when you stop typing for a moment
  useEffect(() => {
    if (!needsLookup) return;
    let isOld = false; // true when you typed something else in the meantime
    const timer = setTimeout(async () => {
      const result = await lookUpFood(text);
      if (!isOld) setFound({ text, ...result });
    }, 900);
    return () => {
      isOld = true;
      clearTimeout(timer);
    };
  }, [text, needsLookup]);

  // What the two boxes show: your own number, or else the one that was found
  const shownCalories = calories ?? answer?.calories ?? "";
  const shownProtein = protein ?? answer?.protein_g ?? "";

  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (!text) return;

    // If you press Log before the numbers are there, wait for them first
    let numbers = answer;
    if (needsLookup && !answer) {
      setWaiting(true);
      numbers = await lookUpFood(text);
      setWaiting(false);
      setFound({ text, ...numbers });
      if (numbers.error) return; // the message is on the page now, and pressing Log again saves without numbers
    }
    const finalCalories = calories ?? numbers?.calories ?? "";
    const finalProtein = protein ?? numbers?.protein_g ?? "";

    const saved = await addItem({
      date: date ?? today,
      meal_type: mealType ?? guessMeal(now),
      description: text,
      // An empty box means "I don't know", so send null instead of 0
      calories: finalCalories === "" ? null : Number(finalCalories),
      protein_g: finalProtein === "" ? null : Number(finalProtein),
    });

    // Only empty the form if it was saved
    if (saved) {
      setDescription("");
      setCalories(null);
      setProtein(null);
    }
  }

  // The last meals you ate, each one once. One tap logs the same meal again for today
  const usual = [];
  for (const meal of items) {
    const isNew = !usual.some((m) => m.description.toLowerCase() === meal.description.toLowerCase());
    if (isNew && usual.length < 6) usual.push(meal);
  }

  function eatAgain({ description, calories, protein_g }) {
    addItem({ date: today, meal_type: guessMeal(now), description, calories, protein_g });
  }

  return (
    <>
      <section className="card half">
        <Total name="Protein" value={getTotal(items, "protein_g", today)} target={targets.protein_g} unit="g" />
        <Total name="Calories" value={getTotal(items, "calories", today)} target={targets.calories} />
        {!targets.protein_g && <p className="small push-down">Set your targets on the Today page.</p>}
      </section>

      <section className="card half">
        <h3>Log a meal</h3>
        <form className="form" onSubmit={handleAdd}>
          <label className="whole-line">
            What did you eat?
            <input value={description} onChange={(e) => setDescription(e.target.value)} required />
          </label>
          <label>
            Calories
            <input
              type="number" min="0" max="10000"
              value={shownCalories} onChange={(e) => setCalories(e.target.value)}
            />
          </label>
          <label>
            Protein (g)
            <input
              type="number" min="0" max="1000" step="any"
              value={shownProtein} onChange={(e) => setProtein(e.target.value)}
            />
          </label>
          <label className="medium">
            Meal
            <select value={mealType ?? guessMeal(now)} onChange={(e) => setMealType(e.target.value)}>
              {Object.entries(MEALS).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>
          <label className="medium">
            Date
            <input type="date" value={date ?? today} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <button type="submit" className="button main" disabled={saving || waiting}>Log</button>
        </form>
        {needsLookup && !answer && <p className="dim small" role="status">Looking up the calories...</p>}
        {answer?.items && (
          <p className="dim small" role="status">
            {answer.items.map((item) => `${item.name}, ${item.grams} g: ${item.calories} cal`).join(". ")}.
            {" "}Numbers from USDA. You can change them.
          </p>
        )}
        {answer?.error && <p className="error" role="alert">{answer.error}. You can also type the numbers yourself.</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      {usual.length > 0 && (
        <section className="card full">
          <h3>Log again</h3>
          <div className="chips">
            {usual.map((meal) => (
              <button key={meal.id} type="button" className="chip" disabled={saving} onClick={() => eatAgain(meal)}>
                {meal.description}
              </button>
            ))}
          </div>
        </section>
      )}

      <WeekCard
        className="card full"
        title="Protein, last 7 days"
        now={now}
        getValue={(day) => getTotal(items, "protein_g", day)}
        format={(n) => `${Math.round(n)} g`}
        target={targets.protein_g}
      />

      <section className="card full">
        <h3>Your meals</h3>
        {loading && <p className="dim">Loading...</p>}
        {!loading && items.length === 0 && <p className="dim">No meals yet. Log your first one above.</p>}
        <LongList items={items}>
          {(item) => (
            <li key={item.id} className="row">
              <span>
                {item.description}
                <small>{MEALS[item.meal_type] ?? item.meal_type}, {formatDate(item.date)}</small>
              </span>
              <b>{describe(item)}</b>
              <RemoveButton name={item.description} onClick={() => removeItem(item, item.description)} />
            </li>
          )}
        </LongList>
      </section>
    </>
  );
}

// "81 of 130 g" with a line that fills up
function Total({ name, value, target, unit = "" }) {
  const write = (n) => `${Math.round(n).toLocaleString("en-IN")}${unit && ` ${unit}`}`;
  return (
    <div className="total">
      <h3>{name} today</h3>
      <p className="number">
        {target ? Math.round(value).toLocaleString("en-IN") : write(value)}
        {target > 0 && <small> of {write(target)}</small>}
      </p>
      {target > 0 && <Meter value={value} target={target} />}
    </div>
  );
}

export default Food;
