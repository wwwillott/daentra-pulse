---
name: Daentra Pulse
description: Charcoal glass and mint controls for capacity planning.
colors:
  primary: "#79dcc5"
  ground: "#0b1015"
  glass: "rgba(18, 27, 35, .78)"
  border: "rgba(172, 194, 207, .13)"
  text: "#edf3f5"
  muted: "#a2b2bd"
  input-surface: "#141f28"
  button-surface: "#17232c"
  chart-blue: "#a5b9eb"
  chart-amber: "#e9bd7a"
  chart-red: "#ee9199"
typography:
  body:
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
rounded:
  control: "8px"
  metric: "12px"
  panel: "14px"
components:
  button:
    backgroundColor: "{colors.button-surface}"
    rounded: "{rounded.control}"
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "#10231e"
  input:
    backgroundColor: "{colors.input-surface}"
  section-card:
    backgroundColor: "{colors.glass}"
    rounded: "{rounded.panel}"
---

# Daentra Pulse

## Overview

Charcoal glass, mint controls, and compact operational charts. [Full design record](.impeccable/design-full.md)

## Components

Use native controls with mint keyboard focus. Deployment cards use SpotlightCard lighting and expandable briefs. TargetCursor brackets actionable controls in the tutorial and deployment cards. Touch, keyboard use, and reduced motion retain native behavior.
