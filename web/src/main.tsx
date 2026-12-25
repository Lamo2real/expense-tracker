import "./styles/base.css"; // also brings in the font and the tokens
import "./App.css";
import "./lib/install"; // listens for the browser's install event, which comes early
import { render } from "preact";
import { App } from "./App";
import { startSounds } from "./lib/sound";
import { start } from "./lib/store";
import { loadSentCode } from "./pages/auth/sentCode";

startSounds();
loadSentCode(); // an address kept while a code was on its way is removed once it is too old
void start();
render(<App />, document.getElementById("app")!);

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  addEventListener("load", () => void navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
