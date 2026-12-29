import { useState } from "react";

// A list that shows the first few items, and a button for the rest.
// children is a function that draws one item as an <li>
function LongList({ items, first = 6, children }) {
  const [showAll, setShowAll] = useState(false);
  const hidden = items.length - first;
  const shown = showAll ? items : items.slice(0, first);

  return (
    <>
      <ul className="rows">{shown.map(children)}</ul>
      {hidden > 0 && (
        <button type="button" className="chip more" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show less" : `Show ${hidden} more`}
        </button>
      )}
    </>
  );
}

export default LongList;
