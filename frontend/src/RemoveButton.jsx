// The button at the end of a line. Screen readers also hear what it removes
function RemoveButton({ name, onClick }) {
  return (
    <button type="button" className="chip" aria-label={`Remove ${name}`} onClick={onClick}>
      Remove
    </button>
  );
}

export default RemoveButton;
