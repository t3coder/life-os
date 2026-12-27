import { useEffect, useState } from "react";
import "./News.css";

const API_URL = "http://127.0.0.1:8001/news";

// Turns "2026-12-28T09:30:00Z" into a friendlier date like "28 Dec 2026"
function formatDate(publishedAt) {
  return new Date(publishedAt).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function News() {
  const [articles, setArticles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [message, setMessage] = useState(""); // for example "Added 3 new articles"
  const [error, setError] = useState("");

  // GET: load the saved articles. The backend sends the latest first
  function loadNews() {
    return fetch(API_URL)
      .then((res) => {
        if (!res.ok) throw new Error("Request failed");
        return res.json();
      })
      .then((data) => setArticles(data))
      .catch(() => setError("Could not load the news. Is the backend running?"))
      .finally(() => setLoading(false));
  }

  // Load the saved articles once, when the page opens
  useEffect(() => {
    loadNews();
  }, []);

  // POST: ask the backend to get new articles, then load the list again
  async function handleRefresh() {
    setRefreshing(true);
    setMessage("");
    setError("");
    try {
      const res = await fetch(`${API_URL}/refresh`, { method: "POST" });
      const data = await res.json();
      if (res.ok) {
        setMessage(data.added === 0 ? "No new articles" : `New articles added: ${data.added}`);
        await loadNews();
      } else {
        setError(data.detail); // the backend explains what went wrong
      }
    } catch {
      setError("Could not refresh the news. Is the backend running?");
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <section className="news">
      <div className="news-header">
        <h2>Job Market News</h2>
        <button type="button" onClick={handleRefresh} disabled={refreshing}>
          {refreshing ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {error && <p className="news-error" role="alert">{error}</p>}
      {message && <p className="news-message" role="status">{message}</p>}
      {loading && <p>Loading...</p>}
      {!loading && !error && articles.length === 0 && (
        <p>No news saved yet. Press Refresh to get some.</p>
      )}

      <ul className="news-list">
        {articles.map((article) => (
          <li key={article.id} className="news-card">
            <h3>
              {/* target="_blank" opens the article in a new tab */}
              <a href={article.url} target="_blank" rel="noreferrer">{article.title}</a>
            </h3>
            {article.description && <p>{article.description}</p>}
            <p className="news-details">
              {article.source && `${article.source}, `}
              {formatDate(article.published_at)}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default News;
