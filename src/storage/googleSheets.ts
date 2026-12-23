import fs from "node:fs";
import path from "node:path";
import { authenticate } from "@google-cloud/local-auth";
import { google, type sheets_v4 } from "googleapis";
import { config } from "../config.js";
import type { ListingData } from "../interfaces/ListingData.js";
import { addSeenLinks } from "./seen_links.js";

const SCOPES = ["https://www.googleapis.com/auth/spreadsheets"];
const CREDENTIALS_PATH = path.resolve("credentials.json");
const TOKEN_PATH = path.resolve("token.json");
const BATCH_SIZE = 20;

let sheets: sheets_v4.Sheets;

// Listings waiting to be written. Keyed by URL so a retried request replaces its row instead of duplicating it.
const pending = new Map<string, ListingData>();

/** Signs in with the saved token, or opens the browser consent screen on the first run. */
export async function authorizeGoogleSheets(): Promise<void> {
   if (!config.spreadsheetId) {
      throw new Error("SPREADSHEET_ID is not set. Copy .env.example to .env and fill it in.");
   }

   if (!fs.existsSync(TOKEN_PATH)) {
      const client = await authenticate({ scopes: SCOPES, keyfilePath: CREDENTIALS_PATH });
      const keys = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, "utf8"));
      const { client_id, client_secret } = keys.installed ?? keys.web;
      fs.writeFileSync(
         TOKEN_PATH,
         JSON.stringify({
            type: "authorized_user",
            client_id,
            client_secret,
            refresh_token: client.credentials.refresh_token,
         }),
      );
   }

   const token = JSON.parse(fs.readFileSync(TOKEN_PATH, "utf8"));
   const auth = new google.auth.OAuth2(token.client_id, token.client_secret);
   auth.setCredentials({ refresh_token: token.refresh_token });
   sheets = google.sheets({ version: "v4", auth });
}

/** Queues a listing and writes to the sheet once a full batch is ready. */
export async function addData(listing: ListingData): Promise<void> {
   pending.set(listing.url, listing);
   if (pending.size >= BATCH_SIZE) await finishBatch();
}

/** Writes all queued listings to the sheet. Links are marked as seen only after the write succeeds. */
export async function finishBatch(): Promise<void> {
   if (pending.size === 0) return;

   // Take the batch out first so a handler running in parallel cannot write the same rows.
   const batch = [...pending.values()];
   pending.clear();

   try {
      await sheets.spreadsheets.batchUpdate({
         spreadsheetId: config.spreadsheetId,
         requestBody: {
            requests: [
               {
                  appendCells: {
                     sheetId: config.sheetId,
                     rows: batch.map(toRow),
                     fields: "userEnteredValue",
                  },
               },
            ],
         },
      });
   } catch (error) {
      batch.forEach((listing) => pending.set(listing.url, listing));
      throw error;
   }

   addSeenLinks(batch.map((listing) => listing.url));
}

/** Column order in the sheet. Text goes in as plain strings, so scraped content can never run as a formula. */
function toRow(listing: ListingData): sheets_v4.Schema$RowData {
   const details = listing.tableColumns.map((name, i) => `${name}: ${listing.tableValues[i] ?? ""}`);

   return {
      values: [
         text(listing.url),
         text(listing.title),
         // "By agreement" listings have no numeric price, so the cell stays empty.
         Number.isFinite(listing.price) ? { userEnteredValue: { numberValue: listing.price } } : {},
         text(listing.location),
         text(formatDate(listing.date)),
         text(listing.sellerName),
         text(listing.sellerPhone),
         text(details.join("\n")),
         text(listing.description),
         text(listing.imagesLinks.join("\n")),
      ],
   };
}

function text(value: string): sheets_v4.Schema$CellData {
   return { userEnteredValue: { stringValue: value } };
}

/** Local time as "YYYY-MM-DD HH:MM", which sorts correctly as text. Empty if the date could not be parsed. */
function formatDate(date: Date): string {
   if (Number.isNaN(date.getTime())) return "";
   const pad = (n: number) => String(n).padStart(2, "0");
   const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
   return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
