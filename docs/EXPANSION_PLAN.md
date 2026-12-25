# HomeDecide: Review and Expansion Plan

Reviewed: 2026-12-19. Layout redesign added 2026-12-20. Phase 1 done 2026-12-21; D1 to D4 decided (defaults). Phase 2 done 2026-12-24. Phase 3 done 2026-12-24. Phase 4 done 2026-12-24. Phase 5 done 2026-12-25. Covers `app/engine.py`, `app/static/js/app.js`, `app/templates/index.html`.

## 1. Fixed in this pass

| # | Problem | Fix |
|---|---|---|
| F1 | Tax savings showed as negative numbers (and `-0`) in the buyer table and the CSV. The engine stored the saving with its sign flipped. | Saving is stored as a positive amount, never below 0. Column renamed "Tax Savings (−)" to show it is subtracted from the total. |
| F2 | After the loan was paid off (for example a 15-year loan over a 30-year horizon), the P&I column kept showing the full yearly payment. | P&I is what was actually paid that year: 0 after payoff. |
| F3 | Each yearly row was December's cost × 12, not the year's real total. Insurance showed the next year's inflated amount, so rows did not add up to their totals. | Every column is now the sum of that year's 12 months. |

These fixes carried over into the JavaScript engine in Phase 1.

## 2. Remaining findings

### Calculation correctness (results are wrong today)

| # | Problem | Effect |
|---|---|---|
| C1 | Tax bracket is looked up from **gross** income, not taxable income (gross minus deductions). | A $50k single filer is put in the 22% bracket instead of 12%. Tax savings are overstated for most incomes. |
| C2 | Tax tables mix years: 2023 brackets with the 2024 standard deduction. | All tax savings slightly off. 2026: standard deduction $16,100 single, $32,200 joint, $24,150 head of household. |
| C3 | SALT cap fixed at $10,000. For 2026 it is $40,400 ($20,200 married separately), reduced by 30% of income above $505,000, never below $10,000. It is scheduled to fall back to $10,000 in 2030. State income tax also counts toward the cap and is not asked for. | Property-tax deduction understated for most buyers. |
| C4 | No $750,000 limit on the loan whose interest can be deducted. | Large loans get far too much tax savings ($2M home: about $29k in year 1). |
| C5 | A year's tax saving is credited across the next 12 months, so year 1 gets almost none and the last year is cut short. | Saving shifted by about a year. Small effect on totals, visible on charts. |
| C6 | "Property Tax Growth" compounds the tax **rate** on top of home appreciation. 3% growth turns $10.8k into $70.4k over 30 years (6.5% a year). | Users will read it as "tax grows 3% a year" and get double growth. |
| C7 | Home insurance grows with **rent** inflation. HOA and extra utilities never grow. | Hidden coupling of unrelated inputs. |
| C8 | PMI ends at 20% equity measured on today's home value. Lenders cancel automatically at 78% of the **original** value (or on request at 80%). | PMI ends earlier than in reality when prices rise. |
| C9 | Only the renter invests. When buying is cheaper (for example after payoff), the renter's portfolio shrinks instead of the buyer investing the difference. The buy-minus-rent gap is still right, but each side's net worth is misleading and the renter's can go negative. | Net-worth chart and cards show wrong absolute values. |
| C10 | No input validation on the API. `years=0` crashes; a home price of 0 divides by zero. | 500-style errors, shown as a browser `alert`. |

### Charts and interface

| # | Problem |
|---|---|
| U1 | The break-even line never appears: it relies on the Chart.js annotation plugin, which is not loaded. Its x position is also a decimal year on a category axis. |
| U2 | Charts update only on the Calculate button, and are destroyed and rebuilt each time ("stale"). |
| U3 | No shared hover across charts, no zoom or year-range filter, no click-through from a year to its numbers. |
| U4 | Charts show year-end samples only: no monthly view, no inflation-adjusted view. |
| U5 | Chart.js loads from a CDN at runtime. Errors use `alert()`. Emojis are used as icons. |
| U6 | No loan analysis beyond one monthly payment and two totals. |
| U7 | One crowded screen: a long input sidebar next to results that calculate on page load, before the user has entered anything. No clear start, and no clear way back to change inputs. |

## 3. Expansion plan

### Phase 1: Make the numbers right (C1 to C10, U1). Done 2026-12-21

**Status:** done. The engine moved to the browser (D1): `app/static/js/engine.js` and `tax.js`. The Python engine and `/api/calculate` are removed, and numpy is no longer needed. Tests: `npm test` (37 engine and tax tests) and `python -m pytest` (4 page tests).

What changed versus the plan below:
- Instead of an "itemize anyway" switch, there is an **Other itemized deductions** input. It counts for both buyer and renter, which is more accurate.
- Added: the 2026 **PMI deduction** (phases out above $100k income), a **10-year** loan term, PMI ending at the **loan midpoint** at the latest, and PMI only when the loan starts above 80%.
- The SALT cap follows the calendar: each simulated year uses its own cap, falling to $10,000 in 2030. Brackets and income stay at 2026 values.
- Effect on the default scenario: renting's lead fell from $580k to $553k, and 30-year tax savings fell from $53k to $41k (the bracket is now 22%, not 24%).

Planned items:

1. Tax module with dated tables (`tax_tables.py`): 2026 brackets and standard deductions from the IRS release, SALT cap with phase-down, $750k interest limit. New inputs: state income tax (or rate), "itemize anyway" switch.
2. Bracket from taxable income. Compute savings as tax(standard) − tax(itemized), not excess × marginal rate, so savings across a bracket edge are exact.
3. Credit each year's tax saving in that same year.
4. Separate inputs: property tax tracks home value (optional yearly cap, such as a homestead cap), insurance inflation, HOA inflation.
5. PMI ends at 78% of the original value (option: 80% on request).
6. Both sides invest whatever they save versus the other. Net worth = equity + portfolio for the buyer, portfolio for the renter.
7. Validate inputs (ranges, types). Return field-level errors shown next to the input.
8. Tests for each rule against hand-worked cases.

### Phase 2: New layout (form first, then analysis). Done 2026-12-24

**Status:** done. One form serves both steps: it starts centred on the page and moves into the Edit inputs panel after the first analysis. Address-bar logic lives in `app/static/js/state.js` (tested in `tests/js/state.test.js`). Tests: `npm test` (43) and `python -m pytest` (6).

What was added beyond the plan below:
- **Takeaways** on the Overview tab: year-1 monthly cost against rent, the break-even, tax savings and when PMI ends.
- **Monthly costs** tab: a stacked chart of where each month of owning goes, with rent as a line.
- **Loan** tab (the starting point for Phase 3): loan amount, cash up front, interest paid, payoff year, a yearly interest-versus-principal chart and cumulative totals.
- **Taxes** tab: a year-by-year federal tax table (itemized, standard, SALT cap, interest deducted, bracket, tax saved).
- The open tab is kept in the link (for example `#loan`), and **Start over** resets to the defaults.
- Advanced inputs you change show as dashed chips, and the Advanced heading shows how many were changed.

Planned items:

**Step 1: Start form** (first visit, or "Start over")
- One centred form, no results on screen. Short guided sections: Home and loan, Ownership costs, Rent, Taxes, Market.
- Only the essentials show: price, down payment, rate, term, rent, income, filing status, years. Everything else sits under "Advanced", pre-filled with sensible defaults and a one-line hint each.
- Field checks before analysis (range, required). Errors appear next to the field.
- One button: **Analyze**.

**Step 2: Analysis**
- Top: the verdict ("Buying builds $X more over N years", break-even year) and the key numbers.
- Under it, a strip of your inputs as chips (Price $350k · 20% down · 6.4% · 30 yr · Rent $2,200 …). Clicking a chip opens the editor at that field.
- **Edit inputs** opens a side panel (full screen on phones) with the same form. Changes are marked, and **Recalculate** applies them. **Reset** returns to the last analyzed values.
- Tabs for the results: Overview, Net worth, Monthly costs, Loan analyzer, Taxes, Year by year. Each tab keeps the filters from Phase 4.
- The address bar holds the inputs, so a refresh keeps the analysis and the link can be bookmarked or shared.

**Behaviour**
- No calculation on page load: the first visit shows the form. A link with inputs opens straight to the analysis.
- Back button: analysis returns to the form with the values kept.
- Phones: the form is one column; the analysis puts the tabs in a scrollable row and the editor in a bottom sheet.

### Phase 3: Loan analyzer (in the Loan tab). Done 2026-12-24

**Status:** done, except ARM (still later). Loan math lives in `app/static/js/loan.js` (tested in `tests/js/loan.test.js`, which also checks the schedule matches the main engine); the tab's controls are in `app/static/js/loan-ui.js`. The Interest and principal charts and the schedule follow the option picked in "Show". The comparison updates as you type (it does not change the main analysis, so D4 still holds there). Points break-even is only shown for options with the same term and down payment as option A. Biweekly is modelled as 13 payments a year. Tests: `npm test` (55) and `python -m pytest` (7).


- **Amortization schedule:** monthly and yearly, filter by year range, search a payment number, export.
- **Interest vs principal:** per-payment split, cumulative interest, the month principal overtakes interest.
- **User-selected options, compared side by side (2 to 4 loans):** term (10/15/20/30), rate, points bought, down payment, extra monthly payment, one-time lump sum, biweekly payments.
- **Results per option:** monthly payment, total interest, payoff date, interest saved versus the base loan, break-even month for buying points.
- **Refinance check:** new rate and closing costs, giving monthly savings, break-even month and lifetime interest change.
- **Later:** ARM (adjustable rate) with caps and reset assumptions.

### Phase 4: Interactive, traceable charts. Done 2026-12-24

**Status:** done. All charts moved from Chart.js to ECharts (D2), served from `app/static/vendor/echarts/` (the 715 KB "common" build, gzipped to about 240 KB by the app; Apache-2.0 licence and notice included). Shared chart code is in `app/static/js/charts.js`. Every year chart uses one x axis in years (months are twelfths), so the crosshair, tooltip and zoom follow the pointer across charts. Hovering a year updates a readout and highlights that year's rows in every table; clicking pins it and opens a "where every dollar went" panel. One filter row (year range, yearly or monthly, buying/renting/both, today's dollars at a chosen inflation rate) applies to all tabs; the net-worth charts also have a drag-to-zoom range slider. Legend entries hide and show series. Each chart has a table view and a save-image button. New views: net-worth gap (two colours split at zero), where each month of owning goes (stacked area), and a sensitivity chart. Live updates (D4 b) are an "Update as I type" switch in the edit panel, off by default, and charts update in place. Tests: `npm test` (56) and `python -m pytest` (10).


- **Live updates:** recalculate as sliders move (debounced), update charts in place instead of rebuilding.
- **Traceable:** one crosshair across every chart. Hover a year anywhere and all charts, cards and the table row for that year highlight together. Click a year to pin it and open a "Year N breakdown" panel (where every dollar went).
- **Filters:** year range (drag to zoom, or a range slider), monthly or yearly view, nominal or inflation-adjusted dollars, show or hide each series, buyer only, renter only or both.
- **Break-even:** marked line with a label, and a "why" tooltip.
- **New views:** where each payment goes (stacked area: interest, principal, tax, insurance, HOA, maintenance, PMI), net-worth gap with a shaded area, and a sensitivity chart showing which input moves the result most.
- Charting library vendored in the app, no runtime CDN.

### Phase 5: Scenarios and sharing. Done 2026-12-25

**Status:** done. A Scenarios tab saves named scenarios in the browser (localStorage, up to 20; saving under an existing name replaces it), opens them, copies each one's link, deletes them, and compares any two (or one with the current analysis): results side by side, the inputs that differ, and a chart of how far buying is ahead in each. "Copy link" next to Edit inputs shares the current analysis. Reports: "PDF report" builds a print layout (key numbers, takeaways, all inputs, three charts, year-by-year table) and opens the print dialog; the CSV now has 22 columns per year. Range of outcomes (Net worth tab): 300 seeded runs with yearly appreciation and returns drawn around your averages (spreads default to 5% and 15%, editable, labelled as assumptions), shown as a middle-80% band with the median run, your averages, and the share of runs where buying ends ahead. Code: `scenarios.js`, `scenarios-ui.js`, `outcomes.js`, `report.js`; the engine takes optional yearly growth paths. Tests: `npm test` (66) and `python -m pytest` (11).


- Save named scenarios, compare two side by side.
- PDF or CSV report of the full analysis.
- Optional: range of outcomes (simulated appreciation and returns), shown as a band instead of one line.

### Phase 6: Quality

- Tests in CI on every push (engine and loan math).
- Accessibility: keyboard use for sliders and charts, a table view of every chart.
- Mobile layout check for the new tabs.

## 4. Decisions needed

| ID | Decision | Options | Recommendation |
|---|---|---|---|
| D1 (decided: b) | Where the math runs | (a) Keep Python, call the API on each change. (b) Move the engine to JavaScript in the browser. | **(b)**: instant updates while dragging sliders, works offline, no server cost. Keep one engine, not two. Python tests move to JavaScript tests. |
| D2 (decided: b) | Chart library | (a) Keep Chart.js and add plugins (annotation, zoom, crosshair). (b) Apache ECharts. | **(b)**: shared crosshair, linked charts, zoom and range slider, and a data-table view come built in. Plugins for (a) are separate projects with uneven upkeep. |
| D3 (decided) | Order | Phase 1 first, or layout and charts first. | **1 → 2 → 3 → 4 → 5 → 6.** Correct numbers first, since better charts on wrong numbers would mislead. The layout comes next because the loan analyzer and the new charts live inside its tabs. |
| D4 (decided: a) | Recalculate on edit | (a) Only when **Recalculate** is pressed. (b) Live as you edit, with Recalculate kept as a button. | **(a)** as you asked, with (b) as an on/off switch once the engine runs in the browser (D1). |

## Sources

- [NerdWallet: 2026 tax brackets](https://www.nerdwallet.com/taxes/learn/2026-tax-brackets)
- [Thomson Reuters: OBBB and itemized deductions (mortgage insurance)](https://tax.thomsonreuters.com/news/what-obbb-means-for-your-clients-itemized-deductions/)

- [IRS: tax year 2026 inflation adjustments](https://www.irs.gov/newsroom/irs-releases-tax-inflation-adjustments-for-tax-year-2026-including-amendments-from-the-one-big-beautiful-bill)
- [Kiplinger: SALT deduction update for 2026](https://kiplinger.com/taxes/salt-deduction-gets-an-update-for-2026-taxes)
- [The Tax Adviser: the 2025 SALT changes](https://www.thetaxadviser.com/issues/2026/mar/cap-raised-strings-attached-the-2025-salt-shake-up/)
