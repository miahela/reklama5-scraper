// Offline tests. A fake HTTP client serves made-up pages and a fake Sheets client records
// the rows, so nothing here touches reklama5.mk or Google.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { beforeEach, mock, test } from "node:test";
import { CheerioCrawler } from "crawlee";
import { google } from "googleapis";

const BASE = "https://www.reklama5.mk";
const START_URL = `${BASE}/Search?page=1`;

// Work in a temp folder so token.json, seenLinks.json and .env in the project are never touched.
process.chdir(fs.mkdtempSync(path.join(os.tmpdir(), "reklama5-test-")));
Object.assign(process.env, {
   SPREADSHEET_ID: "test-spreadsheet",
   SHEET_ID: "7",
   MAX_PRICE_EUR: "4000",
   MKD_TO_EUR_RATE: "61.5",
   CRAWLEE_PERSIST_STORAGE: "false",
   CRAWLEE_LOG_LEVEL: "ERROR",
});
fs.writeFileSync(
   "token.json",
   JSON.stringify({ type: "authorized_user", client_id: "fake", client_secret: "fake", refresh_token: "fake" }),
);

const { router } = await import("../dist/routes.js");
const { authorizeGoogleSheets, addData, finishBatch } = await import("../dist/storage/googleSheets.js");
const { loadSeenLinks } = await import("../dist/storage/seen_links.js");

const batchUpdate = mock.fn(async () => ({}));
mock.method(google, "sheets", () => ({ spreadsheets: { batchUpdate } }));

const adUrl = (id) => `${BASE}/AdDetails?ad=${id}`;
const readSeen = () => JSON.parse(fs.readFileSync("seenLinks.json", "utf8"));
const appendCells = (call) => call.arguments[0].requestBody.requests[0].appendCells;
const rowValues = (row) =>
   row.values.map((cell) => cell.userEnteredValue?.stringValue ?? cell.userEnteredValue?.numberValue ?? null);

const listing = (id) => ({
   url: adUrl(id),
   title: `Listing ${id}`,
   price: 100,
   location: "Скопје",
   date: new Date(2024, 0, 5, 14, 30),
   sellerName: "Test Seller",
   sellerPhone: "000 000 000",
   tableColumns: [],
   tableValues: [],
   description: "",
   imagesLinks: [],
});

const searchRow = ({ id, title = `Стан ${id}`, price = "300 EUR", date = "денес 10:00" }) => `
   <div class="row ad-top-div">
      <a class="SearchAdTitle" href="/AdDetails?ad=${id}">${title}</a>
      <span class="search-ad-price">${price}</span>
      <div class="ad-date-div-1">${date}<br>Скопје</div>
   </div>`;

const detailsPage = (id, price) => `
   <div>
      <h5 class="card-title">Стан ${id}</h5>
      <div class="col-8">
         <p class="mb-0 defaultBlue">${price}</p>
         <p class="mt-3">Line one<br>=1+1</p>
         <div class="row"><div><p>Квадратура</p></div><div><p>50</p></div></div>
      </div>
      <div class="col-4">
         <div><span><small> 05.01.2024 14:30 </small></span><p>Скопје</p></div>
         <div class="card-body px-2"><h5 class="my-0">Test Seller</h5><h6>000 000 000</h6></div>
      </div>
   </div>`;

// The site leaves the year out. A date a few days ahead can only mean last year.
const MONTHS = ["јан", "фев", "мар", "апр", "мај", "јун", "јул", "авг", "сеп", "окт", "ное", "дек"];
const soon = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
const lastYearDate = `${soon.getDate()} ${MONTHS[soon.getMonth()]} 10:00`;

const html = (body) => ({ type: "text/html; charset=utf-8", body: `<html><body>${body}</body></html>` });
const images = JSON.stringify({ values: ["https://example.com/1.jpg", "https://example.com/2.jpg"] });

const PAGES = {
   [START_URL]: html(
      [
         searchRow({ id: 1 }),
         searchRow({ id: 2, price: "1.250.000 МКД" }), // about 20,000 EUR
         searchRow({ id: 3, title: "Продавам стан" }), // excluded keyword
         searchRow({ id: 4 }), // exported by an earlier run
         searchRow({ id: 5, date: "01.01.2020 10:00" }), // too old
         searchRow({ id: 6, date: "" }), // no date, must not break the page
         searchRow({ id: 8, date: lastYearDate }), // too old, year not shown
         `<a title="Следна" href="/Search?page=2">Следна</a>`,
      ].join(""),
   ),
   [`${BASE}/Search?page=2`]: html(searchRow({ id: 7, price: "По договор" })),
   [adUrl(1)]: html(detailsPage(1, "300 EUR")),
   [adUrl(7)]: html(detailsPage(7, "По договор")),
   // The images endpoint returns JSON. Cover both ways a server can label it.
   [`${BASE}/apiWeb/GetXXLImages?adId=1`]: { type: "application/json; charset=utf-8", body: images },
   [`${BASE}/apiWeb/GetXXLImages?adId=7`]: { type: "text/html; charset=utf-8", body: images },
};

const fakeHttpClient = {
   async stream(request) {
      const url = String(request.url);
      const page = PAGES[url];
      if (!page) throw new Error(`Unexpected request: ${url}`);
      return {
         stream: Readable.from([Buffer.from(page.body)]),
         request,
         url,
         redirectUrls: [],
         statusCode: 200,
         headers: { "content-type": page.type },
         trailers: {},
         complete: true,
      };
   },
   async sendRequest(request) {
      throw new Error(`Unexpected request: ${request.url}`);
   },
};

async function crawl() {
   const crawler = new CheerioCrawler({ requestHandler: router, httpClient: fakeHttpClient, maxRequestRetries: 0 });
   const stats = await crawler.run([{ url: START_URL, label: "reklama5_pagination" }]);
   await finishBatch();
   return stats;
}

beforeEach(async () => {
   batchUpdate.mock.resetCalls();
   fs.rmSync("seenLinks.json", { force: true });
   loadSeenLinks();
   await authorizeGoogleSheets();
});

test("crawls, filters, exports, and skips everything on the next run", async () => {
   fs.writeFileSync("seenLinks.json", JSON.stringify([adUrl(4)]));
   loadSeenLinks();

   const stats = await crawl();
   assert.equal(stats.requestsFailed, 0);
   assert.equal(batchUpdate.mock.callCount(), 1);

   const call = batchUpdate.mock.calls[0];
   assert.equal(call.arguments[0].spreadsheetId, "test-spreadsheet");
   assert.equal(appendCells(call).sheetId, 7);

   const rows = appendCells(call).rows.map(rowValues).sort((a, b) => a[0].localeCompare(b[0]));
   const expected = (id, price) => [
      adUrl(id), `Стан ${id}`, price, "Скопје", "2024-01-05 14:30", "Test Seller", "000 000 000",
      "Квадратура: 50", "Line one\n=1+1", "https://example.com/1.jpg\nhttps://example.com/2.jpg",
   ];
   assert.deepEqual(rows, [expected(1, 300), expected(7, null)]);
   assert.deepEqual(readSeen().sort(), [adUrl(1), adUrl(4), adUrl(7)]);

   loadSeenLinks();
   await crawl();
   assert.equal(batchUpdate.mock.callCount(), 1, "second run must not export anything");
});

test("a failed export does not mark links as seen, and a retry writes each row once", async () => {
   batchUpdate.mock.mockImplementationOnce(async () => {
      throw new Error("Sheets is down");
   });

   await addData(listing(1));
   await assert.rejects(finishBatch(), /Sheets is down/);
   assert.equal(fs.existsSync("seenLinks.json"), false);

   await addData(listing(1)); // Crawlee retries the request, so the same listing arrives again
   await finishBatch();
   assert.equal(appendCells(batchUpdate.mock.calls[1]).rows.length, 1);
   assert.deepEqual(readSeen(), [adUrl(1)]);
});

test("writes to the sheet as soon as a batch of 20 is ready", async () => {
   for (let id = 1; id <= 19; id++) await addData(listing(id));
   assert.equal(batchUpdate.mock.callCount(), 0);

   await addData(listing(20));
   assert.equal(batchUpdate.mock.callCount(), 1);
   assert.equal(appendCells(batchUpdate.mock.calls[0]).rows.length, 20);
});
