import { CheerioCrawler, Request } from "@crawlee/cheerio";
import { authorizeGoogleSheets, finishBatch } from "./storage/googleSheets.js";
import { loadSeenLinks } from "./storage/seen_links.js";
import { config } from "./config.js";
import { router } from "./routes.js";

const crawler = new CheerioCrawler({
   maxRequestRetries: config.maxRequestRetries,
   maxConcurrency: config.maxConcurrency,
   requestHandler: router,
});

async function main(): Promise<void> {
   await authorizeGoogleSheets();
   loadSeenLinks();

   await crawler.run([
      new Request({
         url: config.startUrl,
         method: "GET",
         label: "reklama5_pagination",
         useExtendedUniqueKey: true,
      }),
   ]);

   await finishBatch();
}

main().catch((error) => {
   console.error(error);
   process.exitCode = 1;
});
