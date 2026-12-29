import { useEffect, useEffectEvent, useState } from "react";
import { API } from "./api.js";
import { Meter, WeekCard } from "./Charts.jsx";
import { formatDate, getDay } from "./dates.js";
import { changeGrams, hasChoices, makeMyFood, pickChoice } from "./foodAnswer.js";
import { forgetAnswers, lookUpFood } from "./foodLookup.js";
import LongList from "./LongList.jsx";
import RemoveButton from "./RemoveButton.jsx";
import { getTotal } from "./summary.js";
import { showToast } from "./toast.js";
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

function Food({ now, onSettings }) {
  const { items, older, showAll, loading, saving, error, addItem, removeItem } = useLog(`${API}/meals`);
  const myFoods = useLog(`${API}/my-foods`); // the numbers that you corrected and saved
  const { targets } = useTargets();
  const today = getDay(now);

  // What is typed in the form
  const [date, setDate] = useState(null); // null means today
  const [mealType, setMealType] = useState(null); // null means: guess it from the time
  const [description, setDescription] = useState("");
  const [calories, setCalories] = useState(null); // null means: use the number that was looked up
  const [protein, setProtein] = useState(null);

  const [waiting, setWaiting] = useState(false); // true while Log waits for the numbers
  const [loggedFood, setLoggedFood] = useState(null); // your own numbers that you just logged, to offer saving them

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

  // Did you type a number of your own? Then you can save it for next time
  const isCorrected = shownCalories !== "" && [[calories, answer?.calories], [protein, answer?.protein_g]]
    .some(([typed, number]) => typed !== null && typed !== "" && Number(typed) !== number);
  const typedFood = isCorrected && text
    ? makeMyFood(text, answer, Number(shownCalories), shownProtein === "" ? null : Number(shownProtein))
    : null;
  const newFood = typedFood ?? (text ? null : loggedFood);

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
    if (needsLookup && hasChoices(numbers)) return; // first pick which food it is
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
      setLoggedFood(typedFood);
      setDescription("");
      setCalories(null);
      setProtein(null);
    }
  }

  async function handleSaveFood() {
    const saved = await myFoods.addItem(newFood);
    if (!saved) return;
    forgetAnswers();
    setLoggedFood(null);
    setFound(null); // look it up again, and now it finds your own numbers
    setCalories(null);
    setProtein(null);
    showToast(`Saved. From now on ${saved.name} has your numbers`, () => removeFood(saved));
  }

  async function removeFood(food) {
    await myFoods.removeItem(food, food.name);
    forgetAnswers();
  }

  // The last meals you ate, each one once. One tap logs the same meal again for today
  const usual = [];
  for (const meal of items) {
    const isNew = !usual.some((m) => m.description.toLowerCase() === meal.description.toLowerCase());
    if (isNew && usual.length < 6) usual.push(meal);
  }

  // Did you eat the same few things all month? Then the others are in the older meals
  const needsOlder = usual.length < 6 && older > 0;
  const loadOlder = useEffectEvent(() => showAll());
  useEffect(() => {
    if (needsOlder) loadOlder();
  }, [needsOlder]);

  async function eatAgain({ description, calories, protein_g }) {
    const meal = { date: today, meal_type: guessMeal(now), description, calories, protein_g };
    if (calories === null) {
      // This old meal never got its calories, so look them up now
      setWaiting(true);
      const numbers = await lookUpFood(description);
      setWaiting(false);
      if (numbers.error || hasChoices(numbers)) {
        // You have to choose or type something, so put it in the form
        setDescription(description);
        setCalories(null);
        setProtein(protein_g);
        setFound({ text: description.trim(), ...numbers });
        return;
      }
      meal.calories = numbers.calories;
      meal.protein_g ??= numbers.protein_g;
    }
    addItem(meal);
  }

  return (
    <>
      <section className="card half">
        <Total name="Protein" value={getTotal(items, "protein_g", today)} target={targets.protein_g} unit="g" />
        <Total name="Calories" value={getTotal(items, "calories", today)} target={targets.calories} />
        {!targets.protein_g && (
          <p className="small push-down">
            Set your targets in <button type="button" className="link" onClick={() => onSettings("targets")}>Settings</button>.
          </p>
        )}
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
        {answer?.items && <FoundFoods answer={answer} onChange={setFound} />}
        {answer?.error && <p className="error" role="alert">{answer.error}. You can also type the numbers yourself.</p>}
        {newFood && (
          <p className="small" role="status">
            Your own numbers: {newFood.calories} cal{newFood.protein_g !== null && `, ${newFood.protein_g} g protein`}.{" "}
            <button type="button" className="link" disabled={myFoods.saving} onClick={handleSaveFood}>Save for next time</button>
          </p>
        )}
        {(error || myFoods.error) && <p className="error" role="alert">{error || myFoods.error}</p>}
      </section>

      {usual.length > 0 && (
        <section className="card full">
          <h3>Log again</h3>
          <div className="chips">
            {usual.map((meal) => (
              <button key={meal.id} type="button" className="chip" disabled={saving || waiting} onClick={() => eatAgain(meal)}>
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
        <LongList items={items} older={older} onShowAll={showAll}>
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

      {myFoods.items.length > 0 && (
        <section className="card full">
          <h3>My foods</h3>
          <p className="dim small">Your own numbers. They are used before any other number.</p>
          <LongList items={myFoods.items}>
            {(food) => (
              <li key={food.id} className="row">
                <span>
                  {food.name}
                  <small>{food.grams === null ? "One serving" : `${food.grams} g`}</small>
                </span>
                <b>{describe(food)}</b>
                <RemoveButton name={food.name} onClick={() => removeFood(food)} />
              </li>
            )}
          </LongList>
        </section>
      )}
    </>
  );
}

// What was found: "Poha, 150 g". You can change the grams, and pick one if it wasn't sure
function FoundFoods({ answer, onChange }) {
  return (
    <div className="found small" role="status">
      {answer.items.map((item, i) => (item.choices.length > 0
        ? (
          <div key={i} className="quick">
            <p>Which {item.name} is it?</p>
            <div className="chips">
              {item.choices.map((choice) => (
                <button key={choice.name} type="button" className="chip" onClick={() => onChange(pickChoice(answer, i, choice))}>
                  {choice.name}{choice.grams !== null && `, ${choice.grams} g`}: {choice.calories} cal
                </button>
              ))}
              <button
                type="button" className="quiet-button"
                onClick={() => onChange({ text: answer.text, error: "None of these" })}
              >
                None of these
              </button>
            </div>
          </div>
        )
        : (
          <p key={i}>
            {item.name}
            {item.grams !== null && (
              <>
                ,{" "}
                <input
                  type="number" min="1" max="5000" step="any" aria-label={`Grams of ${item.name}`}
                  value={item.typed ?? item.grams} onChange={(e) => onChange(changeGrams(answer, i, e.target.value))}
                />
                {" "}g
              </>
            )}
            : {describe(item)}
            {item.source === "mine" && <span className="dim">. Your own numbers</span>}
            {item.source === "usda" && item.usda_name !== item.name && <span className="dim">. USDA: {item.usda_name}</span>}
          </p>
        )))}
      {!hasChoices(answer) && <p className="dim">An estimate, because home recipes differ. You can change the grams and the numbers.</p>}
    </div>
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
