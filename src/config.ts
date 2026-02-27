import "dotenv/config";

export const config = {
   /** Google Sheets spreadsheet ID (required) */
   spreadsheetId: process.env.SPREADSHEET_ID ?? "",

   /** Numeric sheet tab ID — found in the URL after gid= (0 = first sheet) */
   sheetId: parseInt(process.env.SHEET_ID ?? "0"),

   /** Maximum listing price in EUR — listings above this threshold are skipped */
   maxPriceEur: parseFloat(process.env.MAX_PRICE_EUR ?? "4000"),

   /** MKD (Macedonian Denar) to EUR conversion rate */
   mkdToEurRate: parseFloat(process.env.MKD_TO_EUR_RATE ?? "61.5"),

   /** Number of concurrent crawler requests */
   maxConcurrency: parseInt(process.env.MAX_CONCURRENCY ?? "2"),

   /** Number of request retry attempts on failure */
   maxRequestRetries: parseInt(process.env.MAX_REQUEST_RETRIES ?? "10"),

   /** Starting URL — defaults to Skopje-area classifieds sorted by price */
   startUrl:
      process.env.START_URL ??
      "https://www.reklama5.mk/Search?city=2%2C4%2C28%2C29&cat=24&q=&f31=&priceFrom=&priceTo=&f33_from=&f33_to=&f36_from=&f36_to=&f35=&f37=&f138=&f10016_from=&f10016_to=&f10042=&sell=0&sell=1&buy=0&buy=1&trade=0&trade=1&includeOld=0&includeOld=1&includeNew=0&includeNew=1&cargoReady=0&DDVIncluded=0&private=0&company=0&page=1&SortByPrice=1&zz=1&pageView=%2C1",
};
