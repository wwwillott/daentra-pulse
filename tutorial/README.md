# Editing the visual tutorial

Open **Workspace → Tutorial**, then **Play the story**. One 36-second timeline moves through six visual steps from public inputs to a GPU capacity proposal. Pause or scrub anywhere; the connected markers jump to a step. There is no chapter sidebar, repeated play/replay control, or exposed technical panel. Reduced-motion users get complete still frames and a Next step button. Playback pauses when the browser tab is hidden.

**Explore this step** pauses the story and reveals the existing formulas, detailed diagrams, tensor inspector, calculator and source records. These components mount only when opened. Tutorial experiments remain separate from dashboard settings.

## Edit words or reorder the flow

Edit `tutorial/lessons.json` and reload the dashboard. Editorial changes require no frontend rebuild.

| Field | Used for |
| --- | --- |
| `id` | Unique stable step identity. |
| `flow_label` | Short marker label, ideally one word. |
| `visual_title` | Main headline, ideally three to six words. |
| `visual_caption` | The one visible explanatory sentence, ideally under fifteen words. |
| `label`, `title` | Detailed view and text-fallback naming. |
| `summary`, `takeaway`, `formula`, `detail` | Explanation available when exploring the step. |
| `files` | Relevant implementation paths. |
| `schema` | Snapshot row to inspect: `clinics`, `trends`, or `features`. |
| `scene` (optional) | Renderer key to reuse, defaulting to `id`. |

Move objects in the array to reorder steps. Each step adds six seconds to the continuous playback. Existing lessons without visual fields fall back to `label` and `takeaway`; add short visual fields for the clearest result. Text is escaped, and invalid JSON, duplicate IDs, missing required text or invalid visual fields produce a recoverable tutorial error. Dashboard remains usable.

## Add or change a visual

- `FlowVisual.jsx` contains the simple animated illustrations. Register a renderer in `FLOW_VISUALS` with the key referenced by the lesson. It receives `{ data, p }`, where `p` is local progress from zero to one. Keep labels brief; use the caption for meaning. Unknown renderers fall back to the step label.
- `flow.mjs` maps the single story timeline to a step and its local progress. `usePlayback.js` owns pause, replay, scrubbing, visibility handling and reduced-motion behavior. Don't add separate autoplay loops.
- `Scenes.jsx` retains the richer diagrams and calculator shown only under Explore. Register an optional detailed renderer in `SCENES` under the same key.
- `flow.css` owns the simplified story layout. `tutorial.css` supplies common controls and the expanded inspectors.

Use actual snapshot values for signal curves, tensors, attention and model output. The clinic-merging illustration uses fictional records and is labeled illustrative. The capacity visual represents one example facility and shows exact totals; at most twenty GPU symbols are drawn. Animations are SVG geometry and require no external image hosting.

After changing JavaScript or CSS:

```sh
cd frontend/deployment-cards
npm ci
npm run build
npm test
```

The Python app serves the included `dist/` assets. Normal startup needs no Node server, npm installation, CDN or paid API. React Bits Target Cursor highlights controls for fine-pointer users; SpotlightCard remains in the optional capacity inspector. Touch, keyboard and reduced-motion use retain native behavior.

## Data and calculation ownership

`src/tutorial.py` packages the current metro and scenario: thirty search/FFT rows, exact 14×10 raw and standardized model inputs, attention, hidden-state summaries, one clinic, infrastructure constants and sample rows. Scaler statistics match the checkpoint in `src/model.py`. `src/react_bits.py` reads and validates the editable lessons. The main dashboard and prediction pipeline are unchanged.

`math.mjs` mirrors `src/allocator.py`; both are checked against six allocation fixtures. Change the implementations and fixtures together when changing a formula. The expanded calculator holds the cohort maximum fixed during experiments and explicitly clips priority to 0–100; all-zero weights produce zero without division.

Model training is synthetic, clinical demand accuracy is unvalidated, clinic size is estimated, and allocations never provision real infrastructure. Source provenance remains under Explore → Data & source files. Keep these distinctions when editing.

## Verification

```sh
.venv/bin/python -m unittest discover -s tests -v
cd frontend/deployment-cards
npm test
```

Tests cover payload/scaler correctness, all eight metro/scenario snapshots, causal FFT, formula parity, six visual stages, timeline boundaries, escaped content and a concise default view with technical components unmounted. Browser rendering and perceived motion remain unverified in this workspace. Check the full story, pause/scrub/replay, reduced-motion Next step, phone layout, and the expanded calculator in a browser.
