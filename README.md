# HomeDecide

**Should you buy or rent? Run the numbers.**

A free buy vs rent calculator that models the true financial picture — equity growth, opportunity cost, break-even year, and net worth projection over any time horizon.

Live at [homedecide.aspenitservices.com](https://homedecide.aspenitservices.com)

---

## What It Does

Most buy vs rent calculators show you a single number. HomeDecide shows you the full simulation:

- **Break-even year** — the exact year buying becomes cheaper than renting
- **Net worth projection** — side-by-side wealth trajectory for buyer vs renter
- **True cost of ownership** — mortgage, PMI, property tax, maintenance, insurance
- **Opportunity cost** — what the down payment earns if invested instead
- **Linked interactive charts** — net worth, net-worth gap, home value and equity, monthly costs, where each payment goes, loan analyzer, taxes and PMI, sensitivity; one crosshair across charts, year range, monthly view, today's dollars, pin a year for a full breakdown
- **Year-by-year tables** — full amortization breakdown for both scenarios
- **CSV / TXT export** — download your results

---

## Inputs

| Category | Parameters |
|---|---|
| Home | Purchase price, down payment %, mortgage rate, loan term |
| Costs | Property tax (with optional assessment cap), HOA, maintenance, home insurance, PMI (ends at 78% or 80% of price), each with its own growth rate |
| Rent | Monthly rent, annual rent inflation, renters insurance |
| Taxes | Filing status, income, state income tax, other itemized deductions. 2026 federal brackets, SALT cap with phase-down, $750k interest limit, PMI deduction |
| Market | Home appreciation rate, investment return rate |
| Scenario | Time horizon (years) |

---

## Tech Stack

- **Engine:** JavaScript, runs in the browser (`app/static/js/engine.js`, `tax.js`)
- **Server:** Python 3.12, Flask (serves the page only)
- **Frontend:** Vanilla JS modules, ECharts (vendored, no CDN)
- **Infrastructure:** Docker, Google Cloud Run

---

## Local Development

```bash
# Clone
git clone git@github.com:sainathyai/HomeInvestmentCalculator.git
cd HomeInvestmentCalculator

# Install dependencies
pip install -r requirements.txt

# Run
python run.py
# → http://localhost:5000

# Tests
npm test            # engine, tax rules, loan math and link state (Node 20+)
python -m pytest    # page and static files
```

---

## Deployment

Deployed to Google Cloud Run via source deploy:

```bash
gcloud run deploy homedecide \
  --source . \
  --region us-central1 \
  --project pdfmerger-pro-app
```

---

## Defaults

The form starts from current-market defaults aimed at active buyers and sellers ($500k home, 7.21% rate, 2% property tax, $2,600 rent). Sources and the link-version rule are in [docs/DEFAULTS.md](docs/DEFAULTS.md).

## Project Structure

```
app/
  static/
    css/style.css     # Design system, dark/light theme
    js/app.js         # form, views, tabs, filters, year tracing, exports
    js/charts.js      # ECharts helpers (shared year axis, table view)
    js/engine.js      # buy-vs-rent simulation
    js/tax.js         # 2026 federal tax rules
    js/loan.js        # amortization, loan comparison, refinance
    js/loan-ui.js     # Loan tab
    js/state.js       # inputs in the address bar
    js/scenarios.js   # saved scenarios (browser storage) and input diff
    js/scenarios-ui.js# Scenarios tab
    js/outcomes.js    # range of outcomes (seeded simulation)
    js/report.js      # printable PDF report
    vendor/echarts/   # ECharts 6.1.0 common build + licence
  templates/
    index.html        # Single-page app
Dockerfile
requirements.txt
run.py
```

---

Part of the [Veritas Intel](https://veritasintelai.com) tools ecosystem.
