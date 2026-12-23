import { createCheerioRouter, EnqueueStrategy } from "@crawlee/cheerio";
import { addData } from "./storage/googleSheets.js";
import { isSeenLink } from "./storage/seen_links.js";
import { config } from "./config.js";
import type { ListingData } from "./interfaces/ListingData.js";

export const router = createCheerioRouter();

const BASE_URL = "https://www.reklama5.mk";

// Resolve relative links against the site and never leave it.
const SAME_SITE = { baseUrl: BASE_URL, strategy: EnqueueStrategy.SameHostname };

const MACEDONIAN_MONTHS: Record<string, number> = {
   јан: 0, фев: 1, мар: 2, апр: 3, мај: 4, јун: 5,
   јул: 6, авг: 7, сеп: 8, окт: 9, ное: 10, дек: 11,
};

/**
 * Parses a Macedonian-locale date string from reklama5.mk into a Date object.
 * Handles:
 *  - "денес HH:MM"  (today)
 *  - "вчера HH:MM"  (yesterday)
 *  - "D MMM HH:MM"  (e.g. "5 јан 14:30")
 *  - "DD.MM.YYYY HH:MM"
 */
function stringToDate(str: string): Date {
   const now = new Date();

   if (str.toLowerCase().startsWith("денес")) {
      const [, timePart] = str.split(" ");
      const [hour, minute] = timePart.split(":").map(Number);
      now.setHours(hour, minute, 0, 0);
      return now;
   }

   if (str.toLowerCase().startsWith("вчера")) {
      const [, timePart] = str.split(" ");
      const [hour, minute] = timePart.split(":").map(Number);
      now.setDate(now.getDate() - 1);
      now.setHours(hour, minute, 0, 0);
      return now;
   }

   const parts = str.split(" ");
   if (parts.length === 3 && MACEDONIAN_MONTHS[parts[1]] !== undefined) {
      const day = parseInt(parts[0]);
      const month = MACEDONIAN_MONTHS[parts[1]];
      const [hour, minute] = parts[2].split(":").map(Number);
      const date = new Date(now.getFullYear(), month, day, hour, minute);
      // No year is shown, so in January a "28 дек" listing belongs to last year.
      if (date.getTime() > now.getTime() + 24 * 60 * 60 * 1000) date.setFullYear(now.getFullYear() - 1);
      return date;
   }

   // Fallback: DD.MM.YYYY HH:MM
   const [datePart, timePart] = str.split(" ");
   if (!timePart) return new Date(NaN);
   const [day, month, year] = datePart.split(".").map(Number);
   const [hour, minute] = timePart.split(":").map(Number);
   return new Date(year, month - 1, day, hour, minute);
}

function isOlderThanAWeek(date: Date): boolean {
   return date.getTime() < Date.now() - 7 * 24 * 60 * 60 * 1000;
}

function cleanText(str: string): string {
   return str.trim().replace(/\s\s+/g, " ");
}

function parsePrice(text: string): number {
   const price = parseInt(text.replace(/[.,]/g, ""));
   const lower = text.toLowerCase();
   if (lower.includes("mkd") || lower.includes("мкд")) {
      return Math.round(price / config.mkdToEurRate);
   }
   return price;
}

// Keywords that identify "for sale" / "wanted" posts to skip.
// Edit this list to tune which listings are collected.
const EXCLUDED_KEYWORDS = [
   "продава", "продавам", "prodavam", "prodava",
   "kratok", "краток", "купувам", "kupuvam",
   "baram", "барам", "prodazba", "продажба",
   "kupuvajte", "купувајте",
];

function containsExcludedKeyword(str: string): boolean {
   const lower = str.toLowerCase().trim();
   return EXCLUDED_KEYWORDS.some((word) => lower.includes(word));
}

router.addHandler("reklama5_pagination", async ({ $, log, addRequests }) => {
   const detailLinks: string[] = [];

   $(".row.ad-top-div").each((_, element) => {
      const priceText = $(element).find(".search-ad-price").text();
      const price = parsePrice(priceText);

      const dateText = $(element)
         .find(".ad-date-div-1")
         .find("br")
         .replaceWith("CHANGE")
         .end()
         .text()
         .split("CHANGE")[0]
         .replace(/\s\s+/g, " ")
         .replace("\n", "")
         .trim();

      const date = stringToDate(dateText);

      if (isNaN(date.getTime())) {
         log.warning(`Could not parse date: "${dateText}"`);
         return;
      }

      const link = $(element).find(".SearchAdTitle").attr("href");
      if (!link) return;

      const fullUrl = `${BASE_URL}${link}`;
      const title = cleanText($(element).find(".SearchAdTitle").text());

      if (
         (price <= config.maxPriceEur || isNaN(price)) &&
         !isOlderThanAWeek(date) &&
         !isSeenLink(fullUrl) &&
         !containsExcludedKeyword(title)
      ) {
         detailLinks.push(link);
      }
   });

   if (detailLinks.length === 0) return;

   await addRequests(detailLinks, { ...SAME_SITE, label: "reklama5_details" });

   const nextPage = $(`a[title="Следна"]`).attr("href");
   if (nextPage) {
      await addRequests([nextPage], { ...SAME_SITE, label: "reklama5_pagination" });
   }
});

router.addHandler("reklama5_details", async ({ request, $, addRequests }) => {
   const url = request.url;
   const price = parsePrice($(".mb-0.defaultBlue").text());
   const location = cleanText($("div.col-4:nth-child(3) > div:nth-child(1) > p").text());
   const dateString = $("div.col-4:nth-child(3) > div:nth-child(1) > span:nth-child(1) > small").text();
   const date = stringToDate(cleanText(dateString));

   const tableColumns: string[] = [];
   $("div[class='col-8'] .row > div:nth-child(odd) p").each((_, el) => {
      tableColumns.push(cleanText($(el).text()).replace(/:$/, ""));
   });

   const tableValues: string[] = [];
   $("div[class='col-8'] .row > div:nth-child(even) p").each((_, el) => {
      tableValues.push(cleanText($(el).text()));
   });

   const postData: Omit<ListingData, "imagesLinks"> = {
      url,
      title: cleanText($(".card-title").text()),
      price,
      location,
      date,
      sellerName: cleanText($("h5.my-0").text()),
      sellerPhone: cleanText($("div[class='card-body px-2'] h6").text()),
      tableColumns,
      tableValues,
      description: cleanText($(".col-8 p.mt-3").first().find("br").replaceWith("\n").end().text()),
   };

   const adId = url.split("ad=")[1];
   await addRequests([`/apiWeb/GetXXLImages?adId=${adId}`], {
      ...SAME_SITE,
      label: "reklama5_images",
      userData: { postData },
   });
});

router.addHandler("reklama5_images", async ({ request, $, json }) => {
   const { postData } = request.userData as { postData: Omit<ListingData, "imagesLinks"> };

   // This endpoint returns JSON. Crawlee parses it into `json` when it is served as
   // application/json. When it is served as HTML, the JSON string is the document text.
   // eslint-disable-next-line @typescript-eslint/no-explicit-any
   const imagesData = (json ?? JSON.parse(($ as any).text())) as { values: string[] };

   const listing: ListingData = {
      ...postData,
      // The request queue stores userData as JSON, so the date comes back as a string (or null if invalid).
      date: new Date(postData.date ?? NaN),
      // The site leaves out "https:", which would not work as a link in a sheet.
      imagesLinks: (imagesData.values ?? []).map((link) => new URL(link, BASE_URL).href),
   };

   await addData(listing);
});
