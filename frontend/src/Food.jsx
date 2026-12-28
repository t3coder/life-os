import { useState } from "react";
import { formatDate, getToday, useLog } from "./useLog.js";
import "./Log.css";

const API_URL = "http://127.0.0.1:8001/meals";

function Food() {
  const { items, loading, saving, error, addItem, deleteItem } = useLog(API_URL);

  // What is typed in the form
  const [date, setDate] = useState(getToday);
  const [mealType, setMealType] = useState("breakfast");
  const [description, setDescription] = useState("");
  const [calories, setCalories] = useState("");
  const [protein, setProtein] = useState("");

  async function handleAdd(event) {
    event.preventDefault(); // stop the browser from reloading the page
    if (!description.trim()) return;

    const saved = await addItem({
      date: date,
      meal_type: mealType,
      description: description.trim(),
      // An empty box means "I don't know", so send null instead of 0
      calories: calories === "" ? null : Number(calories),
      protein_g: protein === "" ? null : Number(protein),
    });

    // Only empty the form if it was saved
    if (saved) {
      setDescription("");
      setCalories("");
      setProtein("");
    }
  }

  return (
    <section className="log">
      <h2>Food</h2>

      <form className="log-form" onSubmit={handleAdd}>
        <label className="log-medium">
          Date
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </label>
        <label className="log-medium">
          Meal
          <select value={mealType} onChange={(e) => setMealType(e.target.value)}>
            <option value="breakfast">Breakfast</option>
            <option value="lunch">Lunch</option>
            <option value="dinner">Dinner</option>
            <option value="snack">Snack</option>
          </select>
        </label>
        <label className="log-wide">
          What did you eat?
          <input value={description} onChange={(e) => setDescription(e.target.value)} required />
        </label>
        <label>
          Calories
          <input
            type="number" min="0" max="10000"
            value={calories} onChange={(e) => setCalories(e.target.value)}
          />
        </label>
        <label>
          Protein (g)
          <input
            type="number" min="0" max="1000" step="any"
            value={protein} onChange={(e) => setProtein(e.target.value)}
          />
        </label>
        <button type="submit" disabled={saving}>Log</button>
      </form>

      {error && <p className="log-error" role="alert">{error}</p>}
      {loading && <p>Loading...</p>}
      {!loading && !error && items.length === 0 && <p>No meals yet. Log your first one above.</p>}

      <ul className="log-list">
        {items.map((item) => (
          <li key={item.id}>
            <div className="log-info">
              <p className="log-title">{item.meal_type}</p>
              <p>{formatDate(item.date)}</p>
              <p>{item.description}</p>
              {item.calories !== null && <p>Calories: {item.calories}</p>}
              {item.protein_g !== null && <p>Protein: {item.protein_g} g</p>}
            </div>
            <button
              type="button"
              aria-label={`Delete food entry from ${formatDate(item.date)}`}
              onClick={() => deleteItem(item.id)}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default Food;
