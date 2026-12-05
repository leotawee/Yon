import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";
import "./tailwind.css";
import { installTauriStub } from "./dev-stub";

if (import.meta.env.DEV) {
  // Static preview in a plain browser (design review). In production builds
  // DEV is false → dead branch; the side-effect-free module tree-shakes out.
  installTauriStub();
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
