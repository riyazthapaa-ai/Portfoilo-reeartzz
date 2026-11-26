# Sales dashboard

A live Bitrix24 sales dashboard for a head of sales, built on the Vibecode V1 API.

- **KPIs** for the selected period: open deal amount, revenue, deal-to-payment conversion, average check.
  Each card shows its formula in the ⓘ tooltip and drills down to the deals behind it.
- **Deal funnel** by stage, switchable between deal count and amount. Click a stage to see its deals.
- **Rep plan vs fact** table, sorted by completion. Reps below 90% of the plan-to-date are highlighted.
- **Revenue by day** with a running total.
- **Filters:** today / week / month / custom range, and funnel (deal category).
- **Empty state** when nothing was created or won in the period.

## How the numbers are defined

| Figure | Definition |
|---|---|
| Cohort | Deals **created** in the period (in the selected funnel). |
| Open deal amount | Sum of cohort deals that are not yet won or lost. |
| Revenue / fact | Sum of deals in a **won** stage whose close date is in the period. |
| Conversion | Won cohort deals ÷ all cohort deals. |
| Average check | Revenue ÷ number of won deals closed in the period. |
| Plan | Each rep's monthly plan × elapsed days in the period ÷ 30.4375. |

The sum of per-rep fact always equals revenue (the API response carries `checks.factMatchesRevenue`).

## Run locally

```bash
cp .env.example .env   # then put your vibe_api_ key in VIBE_API_KEY
npm test
npm start              # http://localhost:3000
```

No npm dependencies; Node.js 20+.

## Layout

- `server.js` serves the UI and calls the Vibecode API server-side (the key never reaches the browser).
- `lib/vibe.js` is the API client, with id-cursor pagination.
- `lib/aggregate.js` computes the dashboard from a set of deals (pure, unit-tested).
- `lib/period.js` parses and validates the period and funnel inputs.
- `lib/plans.js` stores rep plans in `$DATA_DIR/plans.json`.
- `public/` is the frontend (vanilla JS, no build step).
- `assets/icon.svg` is the app icon uploaded to Vibecode.

## Deploy

The app is deployed to a Vibecode standalone server (`runtime: node24`, start `node server.js`,
`dataDirs: ["/opt/data/sales-dashboard"]`, `DATA_DIR` pointing there). The deploy passes
`VIBE_API_KEY` through `env`; it is never committed.
