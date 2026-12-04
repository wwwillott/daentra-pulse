---
name: Daentra Pulse
description: Phosphor-on-obsidian CRT oscilloscope neural pipeline and capacity inspector.
colors:
  ground: "#050a09"
  surface: "#081110"
  surface-elevated: "#0c1715"
  primary: "#3df5a7"
  dental: "#3df5a7"
  medical: "#4dd8ff"
  weather: "#ffb84d"
  calendar: "#8ea6ff"
  npi: "#79e8c8"
  surge: "#ff5c77"
  text: "#e3f4ee"
  muted: "#7da094"
  border: "rgba(114, 214, 178, 0.16)"
  selection: "rgba(61, 245, 167, 0.25)"
  selection-text: "#f4fcf9"
typography:
  display:
    fontFamily: '"Chakra Petch", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
  mono:
    fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace'
rounded:
  control: "6px"
  node: "10px"
components:
  topbar:
    backgroundColor: "rgba(5, 10, 9, 0.92)"
    height: "44px"
  source-icon:
    backgroundColor: "rgba(7, 17, 15, 0.92)"
    rounded: "{rounded.node}"
  button:
    backgroundColor: "{colors.surface-elevated}"
    rounded: "{rounded.control}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#04130d"
---

# Daentra Pulse

## Overview

Phosphor-on-obsidian oscilloscope visualization of the Attention-GRU demand forecasting pipeline (`#050a09` ground, `#3df5a7` dental phosphor, `#4dd8ff` medical cyan, `#ffb84d` weather amber, `#8ea6ff` calendar indigo, `#79e8c8` NPI capacity bus, `#ff5c77` surge peak). Self-hosted `Chakra Petch` and `JetBrains Mono` handle instrument labels and tabular readouts.

## Interaction & Components

- **Full-Viewport Neural Pipeline Canvas (`NeuralCanvas`):** Left-edge clickable data-source icons (`TRENDS`, `CYCLE`, `WEATHER`, `NPI CAM`), 10 feature nodes, 8 GRU hidden clusters, 14-day temporal attention collector, 72-hour surge dial, and GPU allocation bus. Hovering any node or thread illuminates its upstream/downstream causal pathway while dimming unrelated threads.
- **Horizontal Camera Slide (`OscilloscopeApp` + `StageDrawer`):** Selecting any source icon or pipeline stage smoothly slides the canvas left and unfolds inline oscilloscope waveform traces, tensor heatmaps, GRU activations, or GPU capacity sliders (`α`, `γ`, `w1`, `w2`, `w3`) and ranked clinic rows without sidebar menus or card grids.
- **React Bits Primitives:** `TargetCursor`, `ClickSpark`, `Magnet`, `ElectricBorder`, `CountUp`, and `DecryptedText` (with `prefers-reduced-motion` respected throughout).
