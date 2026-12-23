// Offline tests. A fake HTTP client serves made-up pages and a fake Sheets client records
// the rows, so nothing here touches reklama5.mk or Google.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, mock, test } from "node:test";
import { CheerioCrawler, log, LogLevel } from "@crawlee/cheerio";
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
});
fs.writeFileSync(
   "token.json",
   JSON.stringify({ type: "authorized_user", client_id: "fake", client_secret: "fake", refresh_token: "fake" }),
);
log.setLevel(LogLevel.ERROR);

const { router } = await import("../dist/routes.js");
const { authorizeGoogleSheets, addData, finishBatch } = await import("../dist/storage/googleSheets.js");
const { loadSeenLinks } = await import("../dist/storage/seen_links.js");

const batchUpdate = mock.fn(async () => ({}));
const sheetsClient = mock.method(google, "sheets", () => ({ spreadsheets: { batchUpdate } }));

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

// The markup below follows the real pages (class names, nesting, stray whitespace). The content is invented.
const searchRow = ({ id, title = `Стан ${id}`, price = "300\n €            ", date = "Денес\n    10:00" }) => `
   <div class="row ad-top-div " style="position:relative;padding:8px">
      <div class="ad-desc-div col-lg-6 text-left">
         <h3><a href="/AdDetails?ad=${id}" class="SearchAdTitle"> ${title} </a></h3>
         <p class="searchAdDesc">Краток опис</p>
         <span class="search-ad-price">${price}</span>
         <span class="city-span"><i class="fas fa-map-marker-alt"></i> Скопје</span>
         <div class="ad-date-div-2" style="display:none"><span>${date}</span></div>
      </div>
      <div class="ad-date-div-1 col-lg-2 text-right">
         ${date}
         <br>
         <br><a class="favoriteAd text-secondary" data-adid="${id}" title="Зачувај"></a><br><br>
      </div>
   </div>`;

const detailsPage = (id, price) => `
   <div class="card border-0">
      <div class="card-body px-0">
         <h5 class="card-title">Стан ${id}</h5>
         <div class="card border-0 bg-light pl-2">
            <div class="row">
               <div class="col-4 align-self-center"><h5 class="mb-0 defaultBlue"> ${price} </h5></div>
               <div class="col-4 align-self-center"></div>
               <div class="col-4 align-self-center">
                  <div><span><small>05.01.2024 14:30</small></span><br><p>Скопје</p></div>
               </div>
            </div>
         </div>
         <div class="row">
            <div class="col-8">
               <p class="mt-1"></p>
               <div class="row mt-3">
                  <div class="col-5"><p class="mb-1">Квадратура:</p></div>
                  <div class="col-7"><p class="mb-1">50</p></div>
                  <div class="col-5"><p class="mb-1">Соби:</p></div>
                  <div class="col-7"><p class="mb-1">2</p></div>
               </div>
               <p class="mt-3">
                  Line one<br>=1+1
               </p>
               <p class="mt-3">Категорија: <a><small>Недвижности</small></a></p>
            </div>
            <div class="col-4">
               <div class="card mt-2"><div class="card-body px-2">
                  <p class="my-0"> Се продава од: </p>
                  <div class="row mb-2 mt-2"><div class="col-9"><h5 class="my-0"> Test Seller </h5></div></div>
                  <h6><i class="fas fa-phone-alt mr-1"></i> 000 000 000 </h6>
               </div></div>
            </div>
         </div>
      </div>
   </div>`;

// The site leaves the year out. A date a few days ahead can only mean last year.
const MONTHS = ["јан", "фев", "мар", "апр", "мај", "јун", "јул", "авг", "сеп", "окт", "ное", "дек"];
const soon = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
const lastYearDate = `${soon.getDate()} ${MONTHS[soon.getMonth()]} 10:00`;

const html = (body) => ({ type: "text/html; charset=utf-8", body: `<html><body>${body}</body></html>` });
const images = JSON.stringify({
   status: true,
   errorCode: 200,
   message: "",
   values: ["//example.com/1.jpg", "//example.com/2.jpg"],
});

const PAGES = {
   [START_URL]: html(
      [
         searchRow({ id: 1 }),
         searchRow({ id: 2, price: "1.250.000\n МКД            " }), // about 20,000 EUR
         searchRow({ id: 3, title: "Продавам стан" }), // excluded keyword
         searchRow({ id: 4 }), // exported by an earlier run
         searchRow({ id: 5, date: "01.01.2020 10:00" }), // too old
         searchRow({ id: 6, date: "" }), // no date, must not break the page
         searchRow({ id: 8, date: lastYearDate }), // too old, year not shown
         `<a title="Следна" href="/Search?page=2">Следна</a>`,
      ].join(""),
   ),
   [`${BASE}/Search?page=2`]: html(searchRow({ id: 7, price: "По Договор", date: "<span> Вчера 23:59 </span>" })),
   [adUrl(1)]: html(detailsPage(1, "300 €")),
   [adUrl(7)]: html(detailsPage(7, "По Договор")),
   // The images endpoint returns JSON. Cover both ways a server can label it.
   [`${BASE}/apiWeb/GetXXLImages?adId=1`]: { type: "application/json; charset=utf-8", body: images },
   [`${BASE}/apiWeb/GetXXLImages?adId=7`]: { type: "text/html; charset=utf-8", body: images },
};

const fakeHttpClient = {
   async sendRequest(request) {
      const page = PAGES[request.url];
      if (!page) throw new Error(`Unexpected request: ${request.url}`);
      const response = new Response(page.body, { headers: { "content-type": page.type } });
      // A Response made by hand has an empty url, and Crawlee reads it.
      return Object.defineProperty(response, "url", { value: request.url });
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
      "Квадратура: 50\nСоби: 2", "Line one\n=1+1", "https://example.com/1.jpg\nhttps://example.com/2.jpg",
   ];
   assert.deepEqual(rows, [expected(1, 300), expected(7, null)]);
   assert.deepEqual(readSeen().sort(), [adUrl(1), adUrl(4), adUrl(7)]);

   loadSeenLinks();
   await crawl();
   assert.equal(batchUpdate.mock.callCount(), 1, "second run must not export anything");
});

test("signs in to Google with the token saved by an earlier run", () => {
   const { auth } = sheetsClient.mock.calls.at(-1).arguments[0];
   assert.equal(auth._clientId, "fake");
   assert.equal(auth.credentials.refresh_token, "fake");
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
