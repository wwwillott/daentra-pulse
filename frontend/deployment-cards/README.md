# Deployment cards

React Bits SpotlightCard, integrated into Daentra Pulse as a small local Streamlit component. The component receives the three highest-ranked clinics, displays their actual planning values, and uses native expandable deployment briefs. It makes no network requests, runs no forecasts, and sends no application state back to Python.

The checked-in `dist/` directory includes React and all styles. Normal dashboard startup still needs only Python; no Node server, npm installation, CDN, or extra paid service is required.

To modify and rebuild the frontend:

```sh
cd frontend/deployment-cards
npm ci
npm run build
npm test
```

The upstream component and stylesheet are vendored from:

- https://reactbits.dev/components/spotlight-card
- https://raw.githubusercontent.com/DavidHDev/react-bits/main/src/content/Components/SpotlightCard/SpotlightCard.jsx
- https://raw.githubusercontent.com/DavidHDev/react-bits/main/src/content/Components/SpotlightCard/SpotlightCard.css

Target Cursor is also vendored from React Bits:

- https://reactbits.dev/animations/target-cursor
- https://raw.githubusercontent.com/DavidHDev/react-bits/main/src/content/Animations/TargetCursor/TargetCursor.jsx
- https://raw.githubusercontent.com/DavidHDev/react-bits/main/src/content/Animations/TargetCursor/TargetCursor.css

`src/PulseCursor.jsx` wraps the upstream cursor with the dashboard's mint palette and capability guards. It operates inside the React tutorial and deployment-card iframe, targeting enabled buttons, expandable summaries, range inputs, selects and links. The surrounding native Streamlit dashboard retains its standard cursor. Touch/coarse pointers, reduced-motion preferences, hidden tabs, keyboard interaction, and selectable code blocks use the native cursor. Returning to mouse interaction restores the effect. The wrapper does not access the parent frame or add dependencies.

Retrieved December 3, 2026 (local date). React Bits' MIT + Commons Clause license is preserved in `REACT_BITS_LICENSE.md` and copied into the built third-party notices along with the React, React DOM, and Scheduler licenses. This is an application integration, not a standalone redistribution of the component library.

Daentra adaptations to the upstream file are marked in its source: an `enabled` switch cleans up decorative effects on touch/coarse pointers, reduced-motion preferences, and hidden tabs; keyboard focus updates without animated tracking. The application uses low-intensity mint lighting, no ambient animation, no grain, no press flare, and no neighbor glow. A plain-text alternative remains in the Python dashboard. The Streamlit bridge implements only readiness, incoming render props, and content-height notifications using the components-v1 message protocol.
