import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/inter/600.css";
import "@fontsource/inter/800.css";
import "@/index.css";
import App from "@/App";
import revealWhenPainted from "@/features/startupSnapshot/revealWhenPainted";

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// Launcher document only: the IME keyboard WebView has no cold-start picture to reveal.
if (new URLSearchParams(window.location.search).get("view") !== "keyboard") revealWhenPainted();
