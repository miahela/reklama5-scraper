# Reklama5 Scraper

Watches [reklama5.mk](https://www.reklama5.mk), a Macedonian classifieds site, and sends new listings that match your filters to a Google Sheet.

Checking classifieds by hand means reading the same ads over and over. This scraper remembers what it already exported, so each run only adds listings you have not seen yet.

![Crawl log and three scraped listings](docs/screenshot.png)

*A short test run against the live site, limited to 3 listings, with a stand-in for Google Sheets and a line logged per request. Listing IDs, seller names and phone numbers are masked. The prices of 1 are what the sellers entered.*

## What it does

- Crawls search result pages and follows the pagination
- Keeps listings from the past week that are under a price limit, converting MKD prices to EUR
- Skips titles that contain excluded keywords, such as "for sale" and "wanted" posts
- Opens each matching listing and collects its details, seller info and image links
- Writes rows to Google Sheets in batches
- Marks a listing as seen only after its row was written, so a failed export is picked up again on the next run

## Stack

TypeScript, Node.js, [Crawlee](https://crawlee.dev) (CheerioCrawler), Google Sheets API (`googleapis`) with OAuth, `node:test`

## How to run

You need Node.js 22.15 or higher and a Google account. On Windows, the HTTP client that Crawlee uses also needs the [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/en-US/cpp/windows/latest-supported-vc-redist).

### 1. Install

```bash
git clone https://github.com/miahela/reklama5-scraper.git
cd reklama5-scraper
npm install
```

### 2. Set up Google Sheets access

1. Create a project in the [Google Cloud Console](https://console.cloud.google.com)
2. Enable the **Google Sheets API**
3. Under **Credentials**, create an **OAuth 2.0 Client ID** with the application type *Desktop app*
4. Download the JSON file and save it as `credentials.json` in the project root

The first run opens a browser window so you can approve access. After that, the sign-in is saved in `token.json`. Both files are gitignored.

### 3. Configure

```bash
cp .env.example .env
```

Create a spreadsheet and put its ID in `.env` as `SPREADSHEET_ID`. The ID is the part of the URL between `/d/` and `/edit`.

### 4. Start

```bash
# Run the TypeScript source directly
npm start

# Or compile first, then run
npm run build
npm run start:prod
```

## Configuration

Settings are read from `.env`:

| Variable              | Required | Description                                                       | Default              |
|-----------------------|----------|-------------------------------------------------------------------|----------------------|
| `SPREADSHEET_ID`      | **Yes**  | Google Sheets spreadsheet ID                                      |                      |
| `SHEET_ID`            | No       | Numeric tab ID, found in the URL after `gid=` (`0` = first sheet) | `0`                  |
| `MAX_PRICE_EUR`       | No       | Listings above this price are skipped                             | `4000`               |
| `MKD_TO_EUR_RATE`     | No       | How many MKD make one EUR                                         | `61.5`               |
| `MAX_CONCURRENCY`     | No       | Number of requests running at the same time                       | `2`                  |
| `MAX_REQUEST_RETRIES` | No       | Retries for a failed request                                      | `10`                 |
| `START_URL`           | No       | Search page to start from                                         | Skopje area listings |

To change the city, category or search text, run a search on reklama5.mk and paste the resulting URL into `START_URL`. To change the excluded keywords, edit `EXCLUDED_KEYWORDS` in `src/routes.ts`.

## Output

Each listing becomes one row, in this column order:

URL, title, price (EUR), location, date, seller name, seller phone, details, description, image links

The price cell stays empty for listings without a numeric price. The scraper does not write a header row, so add your own if you want one.

## Tests

```bash
npm test
```

The tests run the real crawler against made-up pages with a fake HTTP client and a fake Sheets client. They need no internet access or Google account.

## Known limits

- Crawling stops at the first results page where nothing matches, so matches on later pages can be missed.
- The page selectors depend on the current reklama5.mk layout. If the site changes, update them in `src/routes.ts`.
- The MKD to EUR rate is a fixed setting, not a live rate.
- If the connection drops right after Google accepts a batch, those rows can be written again on a retry.
- While your Google Cloud app is in "Testing" mode, Google expires the sign-in after 7 days. Delete `token.json` and run again to sign in.
- Rows contain seller names and phone numbers. Keep the sheet private, and check the site's terms before you run this regularly.

## Project structure

```
src/
├── main.ts                Entry point, starts the crawler
├── routes.ts              Page handlers (search results, details, images)
├── config.ts              Settings read from .env
├── storage/
│   ├── googleSheets.ts    Google sign-in and batch writes
│   └── seen_links.ts      Remembers exported links in seenLinks.json
└── interfaces/
    └── ListingData.ts     Shape of a scraped listing
test/
└── scraper.test.mjs       Offline tests
```

## License

ISC
