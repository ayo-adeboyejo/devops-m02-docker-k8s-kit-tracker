// Applies the saved theme, or the device setting, before the first paint
(function () {
  let saved = null;
  try {
    saved = localStorage.getItem("kt-theme");
  } catch (e) {
    // Storage can be blocked; fall back to the device setting
  }
  const dark = saved ? saved === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();
