import { render } from "preact";
import { App } from "./App";
import "./styles.css";

// The Tauri window is a plain document; keep the browser's own context menu out of it.
window.addEventListener("contextmenu", (e) => {
  const target = e.target as HTMLElement;
  if (!target.closest("input, textarea")) e.preventDefault();
});

render(<App />, document.getElementById("app")!);
