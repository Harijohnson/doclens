import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { Tooltip } from "radix-ui"

import "./index.css"
import { SettingsPage } from "./components/settings-page"
import App from "./App.tsx"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Tooltip.Provider delayDuration={400}>
      {window.location.pathname === "/settings" ? <SettingsPage /> : <App />}
    </Tooltip.Provider>
  </StrictMode>
)
