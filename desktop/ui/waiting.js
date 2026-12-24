if (navigator.language.startsWith("sv")) {
  document.documentElement.lang = "sv";
  document.getElementById("title").textContent = "Väntar på internet";
  document.getElementById("text").textContent =
    "Se efter att ditt wifi är på. Kolla öppnas av sig själv så fort det går.";
}
