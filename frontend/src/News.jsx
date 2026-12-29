import { useState } from "react";
import { API } from "./api.js";
import { formatShort, getDay } from "./dates.js";
import LongList from "./LongList.jsx";
import { useLog } from "./useLog.js";

function News() {
  // The saved articles. The backend sends the latest first
  const { items: articles, loading, saving: refreshing, error, send } = useLog(`${API}/news`);
  const [message, setMessage] = useState("");

  // POST: ask the backend to get new articles. The list loads again by itself
  async function handleRefresh() {
    setMessage("");
    const answer = await send("POST", "/refresh");
    if (answer) setMessage(answer.added === 0 ? "No new articles" : `New articles: ${answer.added}`);
  }

  return (
    <section className="card full">
      <header className="card-head">
        <h3>Job market news</h3>
        {message && <span className="dim" role="status">{message}</span>}
        <button type="button" className="chip" onClick={handleRefresh} disabled={refreshing}>
          {refreshing ? "Refreshing..." : "Refresh"}
        </button>
      </header>

      {error && <p className="error" role="alert">{error}</p>}
      {loading && <p className="dim">Loading...</p>}
      {!loading && !error && articles.length === 0 && (
        <p className="dim">No news saved yet. Press Refresh to get some.</p>
      )}

      <LongList items={articles} first={5}>
        {(article) => (
          <li key={article.id} className="row">
            <span>
              {/* target="_blank" opens the article in a new tab */}
              <a href={article.url} target="_blank" rel="noreferrer">{article.title}</a>
              <small>
                {article.source && `${article.source}, `}
                {formatShort(getDay(new Date(article.published_at)))}
              </small>
            </span>
          </li>
        )}
      </LongList>
    </section>
  );
}

export default News;
