# Project Rules: Zwift HUD Overlay (Sauce Clone)

## Tech Stack
- **Desktop Shell:** Electron (latest stable) with TypeScript.
- **Frontend (Widgets & Settings):** React + Vite + Tailwind CSS.
- **Real-time Communication:** Local WebSocket server (`ws` package) running inside the Electron main process (port `8080`).
- **Persistence:** `electron-store` to save window positions, sizes, and lock states.

## Architecture & Modularity
- Separate the codebase into 3 clear directories:
  - `src/main/`: Electron lifecycle, WindowManager, WebSocket server, and Telemetry Providers.
  - `src/shared/`: Shared TypeScript interfaces (`TelemetryData`, `NearbyRider`, `WidgetConfig`).
  - `src/renderer/`: React UI for the Control Panel and individual transparent Widgets.
- **Telemetry Provider Pattern:** Never couple widgets directly to a data source. All data must flow through a `TelemetryProvider` interface so we can seamlessly swap the `MockTelemetryProvider` for a real Zwift/BLE provider later.

## Overlay Window Standards
- All widget windows MUST be:
  - `transparent: true`
  - `frame: false`
  - `alwaysOnTop: true` (using `'screen-saver'` level on Windows/macOS so it stays above borderless games)
  - `hasShadow: false`
  - `resizable: true`
- Support a global **Lock Mode** (`setIgnoreMouseEvents(true, { forward: true })`) toggleable from the Control Panel and via a global shortcut (`Ctrl+Shift+L`).
- When unlocked, display a subtle drag handle/border so the user can reposition and resize widgets. When locked, hide all chrome/handles.

## Code Quality
- Strict TypeScript (`noImplicitAny: true`).
- Use functional React components and custom hooks (`useTelemetry()`).
- Keep widget styling high-contrast, legible over a 3D game background (dark semi-transparent backgrounds `rgba(15, 23, 42, 0.75)` with crisp white/colored typography and `tabular-nums` for numbers).