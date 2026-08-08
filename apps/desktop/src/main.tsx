import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";
import "./enhancements.css";
import "./storage-settings.css";
import "./workspace-monitor.css";
import "./product-utilities.css";
import "./growth-archive.css";

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
