# Research: what the statistics page shows first

Checked December 2026 from public help pages, product pages and forum posts, not from inside the apps. "Decisions" are our judgement, not something a source says.

## What others do
- **Total and categories come first.** [Monzo](https://monzo.com/help/budgeting-overdrafts-savings/trends-spending-and-balance-web) gives month or year totals plus categories. [Swedbank](https://www.swedbank.se/privat/digitala-tjanster/vara-appar/utgiftskollen.html), [SEB](https://sebgroup.com/sv/press/nyheter/ny-funktion-i-sebs-mobilapp-for-battre-ekonomikoll), [Handelsbanken](https://www.handelsbanken.se/sv/privat/vardagstjanster/digitala-tjanster/mobilappen) and [Lunar](https://www.lunar.app/en/personal/budget-and-spend-overview) sort spending into categories. [Nordea](https://www.nordea.se/mobilbanken) adds budgets per category.
- **A number needs a comparison.** [Klarna](https://www.irishtimes.com/business/financial-services/swedish-payments-company-klarna-adds-budgeting-tools-to-app-for-irish-users-1.4879963) compares each month with your own average. [Revolut](https://help.revolut.com/help/accounts/budget-and-analytics/how-can-i-see-my-spending-and-income-analytics/) compares with the previous period. [N26](https://n26.com/en-de/blog/monthly-wrap-up) sums up each month as spent against earned, with top categories.
- **Fixed costs are kept apart.** [Copilot](https://help.copilot.money/en/articles/6045480-dashboard-tab) leaves recurring costs out of its pace graph, [Monarch](https://help.monarch.com/hc/en-us/articles/360048883631-Creating-Your-Budget-in-Monarch) splits fixed from flexible, and [Zlantar](https://www.dagensps.se/foretag/foretagsekonomi/zlantar-haller-koll-pa-dina-utgifter) puts contracts and price rises in focus.
- **Few filters recur:** time and category in [YNAB](https://support.ynab.com/en_us/spending-trends-H1inlhzAc.md); [Monarch](https://help.monarch.com/hc/en-us/articles/21846787088916-Using-Reports) adds merchant, account, tag and amount.

## What users say
Evidence is thin: one forum thread and small studies. [Monzo users](https://community.monzo.com/t/why-is-trends-so-awful/186446) call Trends hard to understand and want a simpler view, figures that agree, and a true "what is left". A [small research debrief](https://uploads-ssl.webflow.com/622f78635138461fdaa690c6/62b098351253ba22326be9f1_6-Research%20Debrief.pdf) names too much information at once as a pain point.

## Decisions
**Two headline figures**, following every filter:
1. **This month** ("Den här månaden"): `overview.months[current_month].total`. Below it, one line: "420 kr less than this time last month". Compare with last month's `fixed` plus its purchases up to the same day, since recurring costs count for the whole month. In January, hide the line (last year is not loaded).
2. **A normal month** ("En vanlig månad"): mean `total` of finished months this year, from the first month with a cost. With no finished month, show "Ready next month", never 0 kr.

When Whole year is chosen, figure 1 becomes **So far this year** (sum through the current month); figure 2 stays. For a past year: the year's total, and the mean from its first month with a cost. Use words with every up or down; never colour alone.

**Main chart:** 12 monthly bars, Jan to Dec, each stacked in two parts: fixed (`fixed`) and other (`total - fixed`). A thin line marks a normal month. Future months are pale and labelled "planned". Tapping a bar selects that month, and figure 1 and the category list follow. Directly below: **Where the money goes**, categories ranked by amount, with icon, bar and kronor. No pie chart: 15 categories make unreadable slices.

**Four filters:**
1. Time: This month / Whole year (default: this month).
2. Year: previous and next, via `GET /api/state?year=`.
3. Category: all or one; tapping a category row does the same. Uses `by_category`.
4. Type: All / Fixed / Other. Other per category = sum of `purchases`; fixed = `by_category` minus that.

No merchant, account, tag, amount or free date filter: the data lacks some of them, and the rest add choices without a clear question behind them.

**Further down, under one closed "More" section**, in this order:
1. Left this month: `me.income - total`, only if income is set and no filter is on.
2. Limits: spent against `budgets[category]`, only categories with a limit.
3. Subscriptions per year: active `recurring` in `subscriptions`, current price x 12 / `every`.
4. Price rises: latest two entries in `recurring.prices` that have taken effect.
5. Loans: `balance`, `this_year_interest`, `next_year_interest`, `payoff_month` from `loan.summary`.
6. Biggest purchases: top five `purchases` in the chosen period.

Left out: forecasts by AI, scores, comparison with other people, net worth. "Left this month" is not a headline because income is optional and the figure would often be empty; Home can lead with it when income is set.
