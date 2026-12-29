// The gear at the top right of every page. It opens Settings
function GearButton({ onClick }) {
  return (
    <button type="button" className="gear-button" aria-label="Settings" onClick={() => onClick()}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.5 1.5M16.5 16.5L18 18M18 6l-1.5 1.5M7.5 16.5L6 18" />
        <circle cx="12" cy="12" r="6.3" />
      </svg>
    </button>
  );
}

export default GearButton;
