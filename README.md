# Reklama5 Scraper

A Node.js/TypeScript web scraper for [reklama5.mk](https://www.reklama5.mk), a Macedonian classifieds website. It monitors new listings, filters by price and recency, and exports results to a Google Sheets spreadsheet.

## Features

- Scrapes listing pages with automatic pagination
- Filters listings by configurable price ceiling (EUR) and age (within the past week)
- Excludes listings based on a configurable keyword list
- Deduplicates across runs — previously seen listings are never re-exported
- Exports data to Google Sheets in batch, including listing details, seller info, and image links
- All configuration via environment variables — no hardcoded values

## Prerequisites

- Node.js v18 or higher
- A Google account with access to Google Sheets
- A Google Cloud project with the **Google Sheets API** enabled and **OAuth 2.0** credentials

## Setup

### 1. Clone and install

```bash
git clone https://github.com/your-username/reklama5-scraper.git
cd reklama5-scraper
npm install
```

### 2. Configure Google Sheets credentials

1. Go to the [Google Cloud Console](https://console.cloud.google.com)
2. Create a project (or select an existing one)
3. Enable the **Google Sheets API**
4. Under **Credentials**, create an **OAuth 2.0 Client ID** (application type: *Desktop app*)
5. Download the credentials JSON and save it as **`credentials.json`** in the project root

> On first run, a browser window opens for you to authorise the app. A `token.json` file is then saved automatically for subsequent runs.

### 3. Create a Google Sheets spreadsheet

Create a new spreadsheet and copy its ID from the URL:

```
https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit
```

### 4. Configure environment variables

```bash
cp .env.example .env
```

Edit `.env` and fill in at minimum `SPREADSHEET_ID`. See the [Configuration](#configuration) section for all options.

## Usage

```bash
# Development (runs TypeScript directly via ts-node)
npm start

# Production (compile first, then run)
npm run build
npm run start:prod
```

The scraper will:
1. Authenticate with Google Sheets
2. Load previously seen links from `seenLinks.json`
3. Crawl listing pages, following pagination until it runs out of new/qualifying listings
4. Export all new listings to your spreadsheet in batches

## Configuration

All settings are read from environment variables (defined in `.env`):

| Variable              | Required | Description                                                              | Default  |
|-----------------------|----------|--------------------------------------------------------------------------|----------|
| `SPREADSHEET_ID`      | **Yes**  | Google Sheets spreadsheet ID                                             | —        |
| `SHEET_ID`            | No       | Numeric sheet tab ID (found in the URL after `gid=`; `0` = first sheet) | `0`      |
| `MAX_PRICE_EUR`       | No       | Maximum listing price in EUR — listings above this are skipped           | `4000`   |
| `MKD_TO_EUR_RATE`     | No       | MKD → EUR conversion rate for price normalisation                        | `61.5`   |
| `MAX_CONCURRENCY`     | No       | Number of concurrent crawler requests                                    | `2`      |
| `MAX_REQUEST_RETRIES` | No       | Request retry attempts on failure                                        | `10`     |
| `START_URL`           | No       | Starting URL — use this to change the city, category, or search query    | Skopje-area listings |

## Project Structure

```
src/
├── main.ts                Entry point — initialises the crawler and starts scraping
├── routes.ts              Crawlee route handlers (pagination → details → images)
├── config.ts              Centralised configuration read from environment variables
├── storage/
│   ├── googleSheets.ts    Google Sheets API integration (batch writes, OAuth)
│   └── seen_links.ts      Persistent deduplication via a local JSON file
└── interfaces/
    └── ListingData.ts     TypeScript interface for a scraped listing
```

## License

ISC
