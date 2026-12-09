(() => {
  const storageKey = "panel-theme";
  const root = document.documentElement;
  const themeColor = document.querySelector('meta[name="theme-color"]');
  let dark = false;

  try {
    dark = localStorage.getItem(storageKey) === "dark";
  } catch {
    // The theme still works when browser storage is unavailable.
  }

  function applyTheme() {
    if (dark) root.dataset.theme = "dark";
    else delete root.dataset.theme;
    themeColor.content = dark ? "#100D1B" : "#233443";
  }

  applyTheme();

  document.addEventListener("DOMContentLoaded", () => {
    const settingsButton = document.getElementById("settingsToggle");
    const settingsPanel = document.getElementById("settingsPanel");
    const settings = settingsButton.parentElement;

    function showSettings(open) {
      settingsPanel.hidden = !open;
      settingsButton.setAttribute("aria-expanded", String(open));
    }

    settingsButton.addEventListener("click", () => showSettings(settingsPanel.hidden));
    document.addEventListener("pointerdown", (event) => {
      if (!settingsPanel.hidden && !settings.contains(event.target)) showSettings(false);
    });
    settings.addEventListener("focusout", (event) => {
      if (event.relatedTarget && !settings.contains(event.relatedTarget)) showSettings(false);
    });
    settings.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !settingsPanel.hidden) {
        event.stopPropagation();
        showSettings(false);
        settingsButton.focus();
      }
    });

    const toggle = document.getElementById("themeToggle");
    toggle.setAttribute("aria-pressed", String(dark));
    toggle.addEventListener("click", () => {
      dark = !dark;
      applyTheme();
      toggle.setAttribute("aria-pressed", String(dark));
      showSettings(false);
      settingsButton.focus();
      try {
        localStorage.setItem(storageKey, dark ? "dark" : "light");
      } catch {
        // Keep the current theme for this page.
      }
    });
  });
})();
