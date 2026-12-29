import { useState } from "react";

// A list that shows the first few items, and a button for the rest.
// children is a function that draws one item as an <li>.
// older is how many more there are in the database, and onShowAll gets those (see useLog.js)
function LongList({ items, first = 6, older = 0, onShowAll, children }) {
  const [showAll, setShowAll] = useState(false);
  const hidden = items.length + older - first;
  const shown = showAll ? items : items.slice(0, first);

  async function handleClick() {
    await onShowAll?.(!showAll);
    setShowAll(!showAll);
  }

  return (
    <>
      <ul className="rows">{shown.map(children)}</ul>
      {hidden > 0 && (
        <button type="button" className="chip more" onClick={handleClick}>
          {showAll ? "Show less" : `Show ${hidden} more`}
        </button>
      )}
    </>
  );
}

export default LongList;
