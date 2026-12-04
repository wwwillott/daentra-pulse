---
version: 1
slug: "src-dashboard-py"
primary_target: "src/dashboard.py"
related_targets: ["frontend/deployment-cards/src/scope/OscilloscopeApp.jsx"]
---

# Oscilloscope Neural Pipeline

Mode: Experience / Operate hybrid. Audience: clinic ops evaluators and technical judges inspecting how public healthcare signals flow through the Attention-GRU into 72-hour surge forecasts and GPU capacity allocation.

## Direction contract
THESIS: Replace the card-and-sidebar dashboard with a full-viewport oscilloscope visualization of the live neural network pipeline where the network itself is the navigation and inspection surface.

OWN-WORLD: Phosphor-on-obsidian CRT graticule (`#050a09` ground, `#081110` surface, `#3df5a7` dental phosphor, `#4dd8ff` medical cyan, `#ffb84d` weather amber, `#8ea6ff` calendar indigo, `#ff5c77` surge peak red), React Bits interactive primitives (`TargetCursor`, `ClickSpark`, `Magnet`, `ElectricBorder`, `CountUp`, `DecryptedText`), zero sidebar menus, zero card grids, and hairline technical framing.

STORY: On arrival, the user sees the entire live neural pipeline from four clickable source icons on the left through features, GRU clusters, temporal attention, and 72-hour surge prediction to GPU allocation on the right. Hovering any node or thread illuminates its causal upstream/downstream signal path while dimming all unrelated threads. Clicking any source icon or pipeline stage smoothly slides the canvas to that section and expands inline waveform/tensor/GPU controls with minimal text.

FIRST VIEWPORT: Top 44px instrument bar (`DAENTRA // PULSE`, SF/SLC toggle, scenario switches, service filter), full-bleed SVG neural pipeline oscilloscope canvas with four left-edge clickable source icons (`NPI`, `TRENDS`, `WEATHER`, `CALENDAR`) and live right-edge `72H SURGE` + `GPU BUS` readouts, plus a 36px bottom stage navigation rail.

FORM: Horizontal sliding oscilloscope pipeline canvas with inline stage expansion. seed: none (pinned) — user pinned "primarily be a visualization of the neural network", "icons for the data sources", "slide along to that part of the chain, and expand", "visual tone should be like an oscilliscope", "Use react bits", "differnt threads to be highlighted and the rest are darker when the user is hovering", "no useless text, overuse of cards, or sidebar menus".

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
