// Runs before the first paint so the chosen theme never flashes. Without a saved choice it follows the device.
(function () {
  var saved = null;
  try {
    saved = localStorage.getItem("jd-theme");
  } catch (e) {
    // Storage can be blocked.
  }
  var dark = saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]').content = dark ? "#111317" : "#f4f5f7";
})();
