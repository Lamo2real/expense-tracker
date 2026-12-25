# Companies and logos

The add sheet finds a company by its name, by another way to write it, or by what it sells ("burgers", "taxi"), and shows its
logo. Most companies are in our own catalogue. The rest come from a live lookup.

## Where things are

| What | Where |
|---|---|
| Companies, one file per area | `web/src/data/catalogue/<area>.ts` |
| Search, the most popular companies, what search words mean | `web/src/data/services.ts` |
| Logos | `web/public/logos/<id>.webp` |
| Live lookup and its logos | `backend/app/brands.py` |
| Company field and the order of live hits | `web/src/pages/add/companies.ts`, `CompanyField.tsx` |

## Add a company

1. Search for it in the app first, also by its old name.
2. Add a row to the area file that fits best:

   ```ts
   ["maxburgers", "MAX Burgers", "food", "max.se", "max,max hamburgare,burger,burgers,hamburgare"],
   // id, name, category, domain, words
   ```

   - The **id** is lower case letters and digits. It is saved with people's costs, so never rename, reuse or remove one.
   - The **words** are other ways to write the name, and what people would search for, in Swedish and English.
   - Well-known companies go near the top of the file. The search takes the first of every file, then the second of every
     file, and so on. The `popular` list in `services.ts` comes before all of them.
3. Add the logo as `web/public/logos/<id>.webp` (see below).
4. If a common search word should give certain companies in a certain order, add or change its line in `guides` in
   `services.ts`. A word may be explained only once.
5. Run `npx vitest run src/data` in `web/`. The tests fail on a missing, extra or wrongly sized logo, a repeated id and a
   word that is explained twice. Then look at the logo in the add sheet.

If a company changes its logo or name, change the file or the name and keep the id. Keep the old name as a word.

## Logos

- 144 x 144 px WebP, square, well filled, clear at 44 px, normally under 8 KB.
- Use the company's own app icon or symbol. Use the word logo only if there is no symbol, on the company's own background.
- Sources, best first: the company's own site (touch icon, manifest icons, press page), its official app in the App Store or
  Google Play, Wikimedia Commons.
- Check that it is the right company and the current logo. Sites built by someone else often have that builder's icon.
- Never draw, trace, generate or guess a logo, and never use another company's or a parent company's. No trustworthy logo
  means no row: the live lookup may still find the company, and people can always add a cost without a logo.
- Always save as WebP. Never put a downloaded SVG in the repo, because it can contain scripts.

## Live lookup

When the catalogue has few good hits, `GET /api/brands?q=` asks Apple's iTunes Search API, first for Sweden, then for the US.
Only the search text is sent, nothing about the person. The answers are cached. These companies get the id `app:<number>`, and
`/brand/<number>` returns the official app icon. A live hit with exactly the typed name comes first; the others come below ours.

It finds only things that have an app. If people often look for something that it misses, add a row.

## Trademarks

All names and logos are trademarks of their owners. They are here only to show which company a cost belongs to. Kolla is not
connected to, sponsored by or approved by any of them. The logos are not covered by a licence for this project's own code. If an
owner asks for a logo to be changed or removed, do it; keep the id so that saved costs still work.
