# Daentra Pulse

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Hackathon judges and business audiences evaluating how public signals can support clinic targeting and inference capacity planning. Technical teammates need inspectable formulas, data structures, and editable lessons.

## Product Purpose

Show how public inputs become ranked clinics and proposed GPU allocations. A tutorial visitor can follow the full journey, replay its mechanisms, inspect the actual selected data, and experiment with formulas. Editors can change chapter copy and sequence without rewriting animation components.

## Positioning

Daentra Pulse connects public registry and demand signals to clinic prioritization and inference capacity in one inspectable planning workflow. The tutorial uses the selected dashboard scenario so viewers can trace the data to each decision.

## Operating Context

The local web application uses Streamlit, FastAPI, and locally bundled React components. Users select a metro, service line, and scenario, then review the shortlist, capacity simulation, and supporting model views. An explicit offline demo provides synthetic data.

## Capabilities and Constraints

The application aggregates public NPI registry records for San Francisco and Salt Lake City / Provo. It combines Google Trends or labeled fallback data with weather and calendar features and runs a synthetic-trained Attention-GRU. Clinic size and staffing pressure are estimates. Forecasts and GPU savings are planning simulations. Infrastructure provisioning and clinic outreach are outside the app's scope. Tutorial experiments leave operational dashboard controls intact.

## Evidence on Hand

- Registry, search, and weather snapshots are kept in `data/raw/`, with processed clinic and feature tables in `data/processed/`.
- The model artifact is `models/surge_attention_gru.pt`. Its training report uses a synthetic holdout.
- The six tutorial chapters are editable in `tutorial/lessons.json`.

## Product Principles

- Lead with plain-language explanations and make technical detail available for inspection.
- Identify the provenance of public, cached, imported, and synthetic inputs.
- Describe forecasts, allocations, and economics as planning estimates and expose their assumptions.
- Let viewers experiment independently of the operational dashboard.
