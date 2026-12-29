// Dark or light, and how much moves. index.html runs this before the page is drawn, so nothing flashes.
// It only puts two words on the <html> element. The colours themselves are in src/index.css.
// The Settings page saves your choice (src/preferences.js) and then calls applyLook again

(() => {
  const root = document.documentElement;
  const wantsLight = window.matchMedia("(prefers-color-scheme: light)");
  const wantsLessMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null; // the browser doesn't allow it
    }
  }

  window.applyLook = () => {
    const look = read("look"); // "dark", "light" or "device". Nothing saved means dark
    const isLight = look === "light" || (look === "device" && wantsLight.matches);
    root.dataset.theme = isLight ? "light" : "dark";
    root.style.colorScheme = root.dataset.theme; // also the empty page, before the colours have loaded
    root.dataset.motion = read("less-motion") === "on" || wantsLessMotion.matches ? "less" : "full";

    // The bar of a phone browser gets the colour of the page
    const background = getComputedStyle(root).getPropertyValue("--background").trim();
    if (background) document.querySelector('meta[name="theme-color"]').content = background;
    window.dispatchEvent(new Event("look")); // for the parts that need to know it changed
  };

  window.applyLook();
  window.addEventListener("load", window.applyLook);
  wantsLight.addEventListener("change", window.applyLook);
  wantsLessMotion.addEventListener("change", window.applyLook);
})();
