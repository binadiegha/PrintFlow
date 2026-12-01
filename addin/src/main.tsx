import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

const mount = () => createRoot(document.getElementById("root")!).render(<App />);

// Office.onReady also resolves when the page is opened in a plain browser,
// which keeps the UI usable for development outside Excel.
if (typeof Office !== "undefined") Office.onReady(mount);
else mount();
