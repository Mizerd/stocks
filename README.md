# Stocks viewer

A website for following US, European and Baltic stock prices, with a personal list that is kept only in the visitor's browser.

![Market overview](docs/screenshot.png)

## Start

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173.

## Deploy

```bash
npx wrangler login
```

```bash
npm run deploy
```

Cloudflare rebuilds and deploys the site on every push to `main` (Workers Builds).

To rename the site, edit `src/config/brand.ts`.

## Project structure

The browser app (`src/`) talks only to the Cloudflare Worker (`worker/`), which fetches market data from the exchanges and caches it. Code used by both sides lives in `shared/`.

```text
.
├── index.html              Page shell; brand placeholders are filled in at build time
├── vite.config.ts          Build: brand tags, web manifest, early data requests
├── wrangler.jsonc          Cloudflare Worker and static asset settings
│
├── shared/                 Used by both the browser and the Worker
│   ├── types.ts            Data shapes passed between the API and the app
│   ├── catalog.ts          Hand-checked stocks and indices, symbol lookup
│   ├── exchanges.ts        Exchanges, trading hours, holidays, time zones
│   ├── funds.ts            Fund categories and fund return periods
│   ├── heatmap.ts          Shape of the heatmap data file
│   └── icb.ts              Industry classification used by the heatmap
│
├── worker/                 Cloudflare Worker: the /api/* endpoints
│   ├── index.ts            Routing, response caching, /api/status checks
│   ├── market.ts           Quotes, summaries, price history, intraday sessions
│   ├── universe.ts         Every covered stock per market, symbol resolution
│   ├── funds.ts            Fund lists and fund lookup
│   ├── http.ts             Fetching upstream sites, memory and edge caching
│   ├── unzip.ts            Reads the Baltic exchange's .xlsx downloads
│   └── providers/          One file per data source
│       ├── provider.ts     The interface every source implements
│       ├── nasdaq.ts       US stocks and indices
│       ├── nordic.ts       Helsinki, Copenhagen and Stockholm
│       ├── euronext.ts     Paris, Amsterdam and Milan
│       ├── baltic.ts       Vilnius, Riga and Tallinn
│       ├── pensionikeskus.ts  Estonian pension funds
│       ├── robur.ts        Swedbank Robur funds (built, currently disabled)
│       ├── funds.ts        Turns a fund list into a data source
│       ├── ecb.ts          Euro exchange rates
│       ├── news.ts         Nasdaq Baltic company news
│       └── wikipedia.ts    Company descriptions
│
├── src/                    Browser app (React)
│   ├── main.tsx, App.tsx   Start-up, routes, page frame
│   ├── settings.tsx        Language, theme and colour-blind palette
│   ├── config/brand.ts     Site name, description and logo
│   ├── i18n/               Lithuanian (lt/) and English (en/) texts
│   ├── pages/              One file per route: Overview, Stock, Portfolio (My list), Screener, About
│   ├── components/         Header, search, charts and shared controls
│   │   ├── overview/       Market overview panels and the heatmap
│   │   ├── stock/          Stock page: price chart, key figures, returns, peers
│   │   ├── fund/           Fund page
│   │   ├── portfolio/      My list: holdings, position form, performance, allocation
│   │   └── screener/       Filters, results table, comparison chart, side-by-side table
│   ├── lib/                Logic without layout
│   │   ├── api.ts          Requests to the Worker and their caching
│   │   ├── universe.ts     Market lists and live quote refreshing
│   │   ├── myList.ts       My list stored in the browser (localStorage), validation
│   │   ├── portfolio.ts    Position values, gains, allocation
│   │   ├── screener.ts     Screener filters, sorting and URL state
│   │   ├── search.ts       Stock search ignoring case and accents
│   │   ├── series.ts       Aligning price histories, comparison returns
│   │   ├── chart.ts, indicators.ts  Chart drawing and technical indicators
│   │   ├── format.ts       Number, date and percentage formatting per language
│   │   └── ...             Smaller helpers (heatmap, treemap, returns, hooks)
│   └── styles/             Colours (tokens.css), base and page styles
│
├── public/                 Static files: icons, heatmap data, company logos
├── scripts/                Manual data refresh: heatmap data and logos
├── tests/                  Vitest tests and fixtures
└── docs/                   Screenshot and open decisions
```
