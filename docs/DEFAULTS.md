# Default inputs

Defaults aim at people actively buying and selling now, not at the whole housing stock. Set 2026-12-25.

| Input | Default | Basis |
|---|---|---|
| Home price | $500,000 | Chosen to reflect where active buying, selling and new construction sit. The national median existing-home price was $409,400 in November 2026 ([NAR](https://www.nar.realtor/newsroom/existing-home-sales-decreased-6-2-percent-in-november)). |
| Mortgage rate | 7.21% | Freddie Mac 30-year fixed average, week of 2026-12-24 ([PMMS](https://www.freddiemac.com/pmms)). |
| Property tax | 2.0% | Chosen for new construction and areas with MUD (municipal utility district) taxes. The national average effective rate is about 0.9% ([NAHB](https://eyeonhousing.org/2026/12/property-taxes-by-state-2025/), [Kiplinger](https://www.kiplinger.com/taxes/states-with-the-lowest-property-tax)); older homes and most areas outside MUDs pay less. |
| Monthly rent | $2,600 | What a $500k home rents for at a price-to-rent ratio of about 16 (Zillow typical home value vs typical rent, mid-2026: [Lofty](https://www.lofty.ai/data/price-to-rent-ratio-by-city), [HomeSage](https://homesage.ai/resources/blog/what-is-the-price-to-rent-ratio/)). ATTOM's 7.45% average gross yield on 3-bedroom rentals would give about $3,100, but it is measured on lower-priced investor homes ([ATTOM](https://www.attomdata.com/news/market-trends/single-family-rental/2026-single-family-rental-market-report/)). |
| Home insurance | $3,000 a year | Kept. National averages for $300k of dwelling coverage run $2,400 to $3,000 ([Insurance.com](https://www.insurance.com/home-and-renters-insurance/coverage/insurance-for-high-net-worth.html), [Insurify](https://insurify.com/homeowners-insurance/knowledge/average-cost-of-homeowners-insurance/), [NerdWallet](https://www.nerdwallet.com/insurance/homeowners/home-insurance-pricing-report-2026)); a $500k home needs more coverage. |

Long-run assumptions (appreciation 3.5%, investment return 7%, growth rates 3%, 20% down, 3% closing, 7% selling) are unchanged.

## Links

Links store only inputs that differ from the defaults, so changing a default would change old links. Links carry a version: `v=2` uses the defaults above; `v=1` links (made before 2026-12-25) fill missing inputs from the old defaults ($350k, 6.4%, 3.0% property tax, $2,200 rent). See `LINK_VERSION` and `LEGACY_DEFAULTS` in `app/static/js/state.js`. When defaults change again, bump the version and add the outgoing values there.

## Next

- Optional ZIP lookup for local price, rent and property tax (D6 b).
- Refresh the rate and market figures on a schedule instead of by hand (D7 b).
