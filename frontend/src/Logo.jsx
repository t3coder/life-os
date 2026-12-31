// The symbol of Tracko: three lanes of a running track that make a T. The orange one is the lane you are in.
// The app icons in public/icons and public/favicon.svg are the same drawing
function Logo() {
  return (
    <svg className="logo" viewBox="10 12 44 41" aria-hidden="true">
      <path d="M10 16h44M10 28h4a12 12 0 0 1 12 12v13" />
      <path className="lit" d="M54 28h-4a12 12 0 0 0-12 12v13" />
    </svg>
  );
}

export default Logo;
