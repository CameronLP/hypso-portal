// before anything is drawn: the chosen mode, or the system's (a file, not inline: the content security policy allows no inline scripts)
(function () { var m = null; try { m = JSON.parse(localStorage.getItem("hypso.theme")); } catch (e) {} if (m !== "light" && m !== "dark") m = "auto";
  document.documentElement.dataset.theme = m === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : m; })();
