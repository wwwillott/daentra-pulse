# Daentra Pulse

Local clinic targeting and demand-driven GPU allocation demo for San Francisco Bay Area and Salt Lake City / Provo. Python 3.11+ runs the FastAPI service and Streamlit dashboard on your own machine with keyless public data and deterministic offline fallback.

## Run

```sh
cd daentra-pulse
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python -m src.ingest_clinics
python -m src.ingest_trends
python -m src.model
streamlit run src/dashboard.py
```

For a reproducible demo without data requests, run both ingestion commands with `--offline`. Dependencies must already be installed. For the REST service, run in another terminal with the environment activated.

```sh
uvicorn src.api:app --host 127.0.0.1 --port 8000
```

Open the dashboard at http://localhost:8501 and interactive API documentation at http://localhost:8000/docs.

```sh
curl http://localhost:8000/health
curl http://localhost:8000/clinics/SF
curl -X POST http://localhost:8000/predict -H 'Content-Type: application/json' -d '{"metro":"SLC","scenario":"inversion"}'
curl -X POST http://localhost:8000/allocate -H 'Content-Type: application/json' -d '{"metro":"SF","scenario":"q4","w1":2,"w2":1,"w3":1,"alpha_scale":1,"gamma_buffer":1}'
```

Scenario identifiers are `baseline`, `inversion`, `q4`, and `storm`. Allocation specialty values are `All`, `Dental`, and `Urgent Care / Medical`. Invalid input receives HTTP 422.

## What the four demos do

| Scenario | Changes to the input | What it demonstrates |
| --- | --- | --- |
| Live Baseline | Uses available source data without an injected shock. Check source labels: cached or synthetic data can be used if a source is unavailable. | Current model output and capacity assumptions. A seasonal baseline can exceed 1.0×. |
| Utah Winter Inversion + Flu Outbreak | Over the last 14 days, raises medical search interest by a ramp reaching 35 points and weather pressure to 0.7. | A simulated respiratory demand increase, intended for the Utah view. |
| Q4 Dental Insurance Expiration Rush | Raises dental search interest by a ramp reaching 30 points and enables the year-end deductible flag. | A simulated dental demand increase before benefits expire. |
| Severe Storm → Reschedule Surge Wave | Multiplies the last five days' searches by 0.60, 0.65, 1.15, 1.40, and 1.45; injects weather pressure followed by a two-day rebound. | Cancellations followed by concentrated rescheduling. |

Interest is capped at 100. Every scenario goes through the same feature builder, trailing-14-day Attention-GRU, clinic ranking, and GPU allocation formula. These are hypothetical stress tests; they do not establish that an outbreak or storm is occurring.

The map explains where to target clinics. The neural inspector shows feature sensitivity, hidden activations, and which days received attention. The FFT view separates recurring patterns from unusual residuals, then compares estimated static and dynamic GPU costs. No scenario provisions cloud hardware. The 14-day allocation curve is illustrative; the model supplies a 72-hour multiplier.

## Diagnose Google Trends

The [pytrends project](https://github.com/GeneralMills/pytrends) is archived, and the [official Google Trends API](https://developers.google.com/search/apis/trends) currently requires alpha access. The keyless integration therefore depends on Google's public Trends endpoints being available from the machine running the app. A fallback is never reported as a successful live fetch.

```sh
.venv/bin/python -m src.ingest_trends --refresh
```

This command prints and saves `data/raw/trends_status_SF.json` and `trends_status_SLC.json`, recording the request stage, exception, HTTP status when available, and source-date coverage on success. A 429 indicates rate limiting; there is no automatic retry loop. Network or parser failures are recorded separately. The full live-verification report also includes these diagnostics. The timezone offset follows each metro's current daylight-saving time.

The latest terminal diagnostics returned HTTP 429 at `interest_over_time` for both metros. After a rate limit, automatic requests pause across both metros for at least one hour, respecting a longer `Retry-After` if Google provides one. The Refresh button does not bypass this cooldown. Waiting does not guarantee that Google will accept the next request.

To use real search data during the block, reload the dashboard and expand **Google Trends data** in the sidebar. Select a metro, open the dental and medical links, and download the **Interest over time** CSV from each Google page. Keep **Past 90 days**, the selected metro, and all five terms. Upload both files to their corresponding controls, then click **Use Google Trends exports**. Repeat for the other metro. [Google's export instructions](https://support.google.com/trends/answer/4365538?hl=en)

The importer validates the English export headers, metro, all five terms, numeric values, and recent daily or weekly date coverage before saving either file. `<1` values are represented by 0.5 index points. Both exports are stored together in `data/raw/trends_import_{metro}.json`, and the shared dashboard/API pipeline labels them `google_trends_csv`. These are user-provided exports; the application cannot authenticate their origin. A valid import takes precedence over automatic requests, including refreshes, until its newest observation is more than seven days old. Download fresh exports at least weekly. Offline mode still selects synthetic data explicitly. Invalid imports leave the previous snapshot intact. Imported data does not make the automatic live-verification check pass.

A successful Google snapshot is retained separately in `trends_google_{metro}.csv`. A failed refresh can reuse that snapshot for up to seven days, explicitly labeled `google_trends_cached_stale`; missing edge days are carried forward. Older or absent snapshots use the labeled synthetic fallback. Daily normalization can interpolate weekly observations, so 90 output rows do not imply 90 directly observed Google values. Source-date coverage is recorded in the status file.

Run isolated ingestion checks without network or changes to local datasets:

```sh
.venv/bin/python -m unittest discover -s tests -v
```

The Google import changes passed 14 isolated unit tests and eight Streamlit import-to-model scenario checks using fixture exports and temporary caches. Eight existing dashboard scenario checks also passed. The user's downloaded SF dental and medical exports have now been imported and verified through all four model scenarios: 90 days from September 5 through December 3, 2026, labeled `google_trends_csv`. Automatic live downloads remain rate-limited. Browser file-picker interaction and visual rendering remain unverified in this workspace.

Google exports can include the current UTC date before the local date rolls over. The importer accepts this boundary case but removes rows ahead of the local date before interpolation or forecasting. Dates after both the current local and UTC date are still rejected. The regression test covers the December 3 local / December 4 UTC boundary seen in the user's exports.

## Data and interpretation

Facilities aggregate unique NPI records at normalized street and ZIP addresses. Individual practitioners and organizations can coexist at one address, so provider counts and inferred operatory counts are estimates. ZIP centroids plus deterministic jitter support visualization only. Map positions are approximate. The search heatmap distributes metro-level search pressure across facilities and does not measure street-level searches. Staffing shortage scores are inverse-provider-density proxies combined with the supplied metro assumptions.

The NPI registry endpoint is `https://npiregistry.cms.hhs.gov/api/`. Clinic requests cap each city/taxonomy query at 200 results, so these datasets are samples. Cached responses and synthetic fallback records include provenance. Synthetic facilities are demonstration records. [NPI registry API](https://npiregistry.cms.hhs.gov/api-page)

Google Trends groups have separately normalized 0–100 interest scales. Keyword groups support relative time changes within a metro, and do not estimate absolute patient counts or directly comparable search volumes. Requests may be rate limited, and the offline generator reproduces weekly cycles, pay cycles, seasonal drift, and regional shocks. Current NWS state-level alerts supply a weather proxy. Unavailable weather is labeled. A two-day lag models rescheduling. [NWS API documentation](https://www.weather.gov/documentation/services-web-api)

The Attention-GRU is trained on semi-synthetic examples, including a synthetic holdout. Its bounded 72-hour multiplier illustrates a forecasting architecture. Attention and local feature salience describe model behavior. Clinical demand accuracy requires observed visit and utilization data. The 14-day GPU curve is an illustrative allocation projection derived from a scenario, with only the 72-hour multiplier supplied by the model.

## Economics and scaling

Dynamic GPUs per facility are `ceil(operatories * 0.5 * (1 + alpha_scale * max(0, surge - 1)) + gamma_buffer)`. Static GPUs per facility are `ceil(operatories * 0.5 * 1.85)`. Both are rounded at the facility level. Monthly savings use 730 hours and the supplied illustrative rate of $1.15 per GPU-hour. Negative savings expose scenarios that exceed the static baseline. Headroom is an estimated capacity margin against modeled load. It does not establish a service-level guarantee.

The app makes no cloud provisioning calls. Running locally incurs no API or hosting bill from this software. Hardware, electricity, internet, and any optional deployment have their own costs. Public sources impose availability and rate limits. Carto map tiles require internet, while cached analytics can run offline.

FastAPI handlers share the same prediction and allocation functions as Streamlit. To scale inference, prebuild caches and the model artifact, distribute identical snapshots to each worker, and run replicated API processes behind a load balancer. Refresh data separately and replace snapshots atomically. Each worker holds its own model instance. Horizontal deployment requires compute resources and is separate from the local $0 demo.

## Project layout

`src/config.py` holds metro and economic assumptions. `ingest_clinics.py` and `ingest_trends.py` manage public data and fallback. `features.py` computes causal rolling velocities and FFT diagnostics. `model.py` trains and serves Attention-GRU predictions. `allocator.py` ranks facilities and computes economics. `nn_visualizer.py` builds neural, spectral, attention, and allocation views. `api.py` and `dashboard.py` are the two entry points.

Raw snapshots reside in `data/raw`, processed facilities and features in `data/processed`, and model weights plus scaler statistics in `models/surge_attention_gru.pt`.

## Verification in this workspace

Source compilation passed. Both ingestion CLIs ran successfully, including offline generation and automatic fallback when the public endpoints could not be reached. The bundled data contains 12 synthetic facilities and 90 daily observations for each metro. Feature checks covered the rolling-mean ratios, 3-day acceleration, calendar boundaries, FFT periodicity, finite inputs, and preservation of past features when future rows are appended. Allocation checks covered 36 parameter combinations, empty tables, zero weights, all specialty filters, and JSON serialization. A registry fixture verified duplicate-query deduplication and merging NPI-1 and NPI-2 at the same address.

The trained PyTorch artifact is included. Its tests cover tensor shapes, attention normalization, gradients, eight scenario inputs, and concurrent first-use model loading. The training report is embedded in the checkpoint and printed by `python -m src.model`. It evaluates synthetic examples only.

All required packages are now installed in the project `.venv`, and their imports pass. Integration verification passed 90 actual ASGI requests through FastAPI routing and validation, including both metros, all four scenarios, all specialty filters, extreme allocation parameters, and invalid requests. Streamlit AppTest passed 48 runs covering those controls, every slider at both extremes, offline mode, and refresh. All four Plotly charts were serialized successfully during each run.

Uvicorn reached application startup, but this agent workspace rejects binding local ports with `Operation not permitted`. Streamlit encountered the same socket restriction. Browser rendering, map tile delivery, and the client-side neural graph therefore remain unverified. Direct NPI, NWS, and Google Trends requests still fail DNS resolution in this workspace, while their fallback paths run successfully. Launch the commands in the Run section from a normal Mac terminal to serve the installed app.

Priority scores divide the requested weighted formula by a reference consisting of maximum modeled surge (2.25), the largest facility in the selected cohort, and maximum shortage (0.98). This preserves surge-weight sensitivity when all facilities share the metro prediction. Scores depend on the selected cohort. A facility with both medical and dental taxonomy records is classified as dental, with all unique NPIs included in the capacity proxy. Synthetic map points use city centroids and deterministic jitter when ZIP geocoding is unavailable.

The included final model trained for 80 epochs on 384 examples in 3.63 seconds in the available PyTorch environment. Synthetic holdout MAE was 0.0268. On the bundled feature snapshots, SF baseline/inversion/Q4/storm predictions were 1.323/1.529/1.466/1.380, and SLC predictions were 1.300/1.531/1.459/1.383. All stress scenarios increased modeled demand. The Live Baseline scenario uses the current seasonal inputs and can exceed the model's 1.0 reference. Absolute surge calibration remains synthetic and needs observed clinical demand data.


To verify live access from a normal terminal while the dashboard is running, execute the diagnostic below. It refreshes both metros through the actual ingestion pipeline, checks dashboard health and all eight model scenarios, and records live versus fallback status in `data/processed/live_verification.json`.

```sh
.venv/bin/python -m src.verify_live
```

A reachable dashboard health endpoint verifies server availability. Visual inspection is still needed for rendered map tiles, the interactive neural graph, chart labels, and layout.


The latest diagnostic run from the user's Terminal confirmed dashboard availability, live NPI data for 529 SF facilities and 480 Utah facilities, and live NWS responses for both metros. Google Trends used the labeled synthetic fallback. This establishes live access from that terminal while agent-workspace network restrictions remain in place.

The frontend has been rebuilt using the installed `emil-design-eng` skill, preserving the requested dark glass direction with charcoal surfaces and mint accents. Four primary numbers lead into the clinic map and ranked deployment focus; a searchable full-width shortlist includes action briefs and CSV export. Ranking and capacity controls are grouped in the sidebar. Source indicators distinguish registry records, Google imports, automatic or stale search data, and synthetic inputs. The Offline demo label accurately describes synthetic mode.

Search and export run in a Streamlit fragment so table interactions do not recompute the whole dashboard. Metric subtitles no longer use directional delta indicators. Chart labels, attention percentages, FFT subplot grids, graph sizing, and static/dynamic allocation styles have been revised. Buttons use brief pointer press feedback, visible keyboard focus, and reduced-motion support. Theme CSS lives in `src/dashboard.css`; the design record is `DESIGN.md`.

The rebuilt frontend passed 21 unit and Streamlit interaction tests, including all 24 metro/scenario/service combinations, empty states, legacy specialties, source labels, slider extremes, and neural graph configuration. Eight fixture-import-to-model checks also passed using temporary caches. The backend data/model/allocation modules and user datasets were preserved during the rebuild. Browser rendering, map tile delivery, screenshot comparisons, and physical-device interactions remain unverified in this session.

Deployment focus now uses [React Bits SpotlightCard](https://reactbits.dev/components/spotlight-card) for the three top-ranked clinics, with subtle mint pointer lighting and expandable deployment briefs. Touch and reduced-motion settings disable decorative effects; plain-text briefs remain available. The component is bundled locally in `frontend/deployment-cards/dist` and served through `src/react_bits.py`. Normal dashboard startup requires no Node server or npm install. Rebuild instructions and upstream attribution are in `frontend/deployment-cards/README.md`.

The React integration passed all 23 Python/Streamlit tests and four Node tests covering rendered content escaping, payload boundaries, parent-message handling, resizing notifications, local bundle assets, and attribution. Streamlit also registered the component with three ranked clinic payloads. Browser rendering and pointer interaction remain unverified in this environment.

## Guided tutorial

Select **Workspace → Tutorial**, then **Play the story**. One 36-second visual flow moves from public sources through clinics, signals, model inputs and forecasting to a capacity proposal. Large animated illustrations and one short caption replace the chapter sidebar and dense explanations. Pause or scrub anywhere. **Explore this step** reveals formulas, source records, the tensor inspector and the allocation playground without changing dashboard settings.

Edit short captions and step order in `tutorial/lessons.json`; no JavaScript rebuild is needed for editorial changes. Animation components, calculation helpers and playback are separate modules under `frontend/deployment-cards/src/tutorial/`. See [tutorial/README.md](tutorial/README.md) for the schema, extension guide, formula ownership and test commands. Reduced-motion mode shows complete still frames with a Next step control. The included bundle runs locally with the existing Python server.

Tutorial verification passed 29 Python/Streamlit tests and nine Node tests, including all eight metro/scenario tutorial snapshots, six-scene rendering, editable-content validation, and JavaScript/Python allocation parity. Code review covered calculation explanations, playback cleanup, and extension documentation. Browser capture could not run because Chrome/Chromium failed to launch, so rendered appearance and perceived smoothness remain unverified.

The React tutorial and deployment briefs also use [React Bits Target Cursor](https://reactbits.dev/animations/target-cursor), with mint brackets snapping to interactive controls. Touch, reduced-motion and keyboard interaction retain native cursor behavior. Native Streamlit controls outside these React sections keep the regular cursor.
