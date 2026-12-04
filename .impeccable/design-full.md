---
name: Daentra Pulse
description: Dark glass operational dashboard with charcoal surfaces, mint controls, and compact data views.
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
---

# Daentra Pulse interface

The user's dark glass direction is retained with quieter charcoal surfaces and mint accents. Emil Kowalski's design-engineering skill guides the interaction details. The installed skill is `.agents/skills/emil-design-eng/SKILL.md`.

## Layout and hierarchy

The sidebar contains metro, service line, and scenario controls. Ranking weights and capacity assumptions use separate expandable sections. Google CSV import remains available in its own section. The Offline demo switch explicitly selects synthetic inputs.

The main view begins with the metro/scenario context and textual source indicators, followed by four primary numbers: 72-hour demand, planned GPUs, monthly savings, and priority clinics. Metric descriptions use captions rather than delta arrows.

Clinic targets pairs the demand map with three ranked deployment candidates. The complete searchable shortlist sits below at full width, with deployment briefs and a CSV export. Search is isolated in a Streamlit fragment and affects only the shortlist/export. Capacity headroom and monthly GPU-hours belong in the capacity tab.

## Surfaces and typography

A charcoal ground supports translucent panels with fine full borders. The sidebar uses 14px blur and chart containers use 12px. Reduced-transparency and unsupported-blur modes use opaque surfaces. A restrained top background tint adds depth without moving decoration.

Typography uses Inter when available and native system fallbacks. Primary numbers use tabular numerals and slightly tighter tracking. Long clinic names wrap. Main content is capped at 1580px. At 1200px, the KPI grid becomes two columns and map/focus panels stack; phone spacing adjusts below 700px. The sidebar uses Streamlit's automatic initial state.

## Interactions

Buttons use a 140ms transform transition with `cubic-bezier(.23,1,.32,1)`. Fine-pointer presses scale to .97. Keyboard focus keeps the control stationary and displays a mint outline. Hover styling is limited to fine pointers. Reduced-motion mode removes movement. Functional charts and tab selection do not use decorative entrance animations.

Native selects, uploaders, buttons, tabs, and the searchable data table retain their keyboard behavior. Disabled imports and refresh actions remain visibly disabled in offline mode. Search fields use 16px text on small screens.

Deployment focus uses React Bits SpotlightCard for its three ranked clinics. A restrained mint spotlight follows fine pointers; touch, reduced-motion preferences, and hidden tabs disable the effect. Native expandable briefs use visible keyboard focus and 44px summary targets. Stable clinic identities preserve open briefs during ranking changes. Plain-text briefs remain available in an expander. The local React bundle has no CDN dependency and opening a brief does not rerun Python. Charts and primary metrics retain stationary presentation.

## Visualizations and meaning

The map retains approximate ZIP/city centroid positions and a capacity-weighted regional demand heatmap. Column height shows estimated operatories. Mint, amber, and rose correspond to priority below 45, 45 to below 75, and 75 or above; the legend states the thresholds. Focus-list tiers use unrounded scores.

The neural inspector shows ten human-readable input labels, eight display groups for 32 recurrent units, attention, and a surge output. Input size and color follow local sensitivity; connections are explicitly schematic. Physics is disabled and the graph uses a valid percentage width.

Attention is expressed as a percentage. FFT plots use solid search interest, a dashed cyclic baseline, and a shaded positive residual. Every subplot uses the same grid theme. The weekly spectrum reference is approximate because a short FFT window has limited frequency resolution. Allocation uses a dashed static line and solid dynamic line; its 14-day projection and 730-hour economic assumptions remain explicit.

## Verification

Streamlit AppTest covers metro/scenario/service combinations, empty search recovery, offline controls, legacy specialties, slider extremes, source labels, and HTML escaping. Import-to-model checks use isolated fixture exports. Browser rendering, physical-device interactions, map tiles, and screenshot comparisons remain unverified because this session cannot connect to a browser.
