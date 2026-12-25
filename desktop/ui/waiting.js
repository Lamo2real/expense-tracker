if (navigator.language.startsWith("sv")) {
  document.documentElement.lang = "sv";
  document.getElementById("title").textContent = "Väntar på internet";
  document.getElementById("text").textContent =
    "Se efter att ditt wifi är på. Kolla öppnas av sig själv så fort det går.";
}

const site = window.__KOLLA_URL__; // set by src-tauri/src/main.rs

/** Asks the site over HTTPS first: a Wi-Fi sign-in page cannot answer for it, so nobody lands on the browser's error page. */
async function openSite() {
  const request = new AbortController();
  const timeout = setTimeout(() => request.abort(), 10_000);
  let wait = 2_000;
  try {
    await fetch(site, { mode: "no-cors", cache: "no-store", signal: request.signal });
    location.replace(site);
    wait = 20_000; // a started load gets time to finish before it is tried again
  } catch {
    // Not reachable yet.
  }
  clearTimeout(timeout);
  setTimeout(openSite, wait);
}

openSite();
