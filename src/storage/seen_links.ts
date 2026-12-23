import fs from "node:fs";

const SEEN_LINKS_PATH = "seenLinks.json";

const seenLinks = new Set<string>();

/** Loads the links exported by earlier runs. A missing file means this is the first run. */
export function loadSeenLinks(): void {
   seenLinks.clear();
   if (!fs.existsSync(SEEN_LINKS_PATH)) return;

   const links = JSON.parse(fs.readFileSync(SEEN_LINKS_PATH, "utf8")) as string[];
   links.forEach((link) => seenLinks.add(link));
}

export function isSeenLink(url: string): boolean {
   return seenLinks.has(url);
}

/** Records links as exported and saves the full list to disk. Call this only after a successful export. */
export function addSeenLinks(urls: string[]): void {
   urls.forEach((url) => seenLinks.add(url));
   fs.writeFileSync(SEEN_LINKS_PATH, JSON.stringify([...seenLinks], null, 2));
}
