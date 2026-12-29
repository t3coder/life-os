// A box for a number that is saved when you leave it or press Enter.
// onSave gets the new number, or null if the box is empty. Other props go to the box, like min and max
function NumberBox({ value, onSave, ...limits }) {
  function handleSave(event) {
    if (!event.target.reportValidity()) return; // the browser says what is wrong
    const number = event.target.value === "" ? null : Number(event.target.value);
    if (number !== (value ?? null)) onSave(number);
  }

  return (
    <input
      key={value} // fill in the box again when the saved number changes
      type="number"
      defaultValue={value ?? ""}
      onBlur={handleSave}
      onKeyDown={(event) => event.key === "Enter" && event.target.blur()}
      {...limits}
    />
  );
}

export default NumberBox;
