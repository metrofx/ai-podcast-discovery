# AI Podcast Discovery

A minimal, dark-mode, mobile-friendly landing page that aggregates the latest episodes of free AI/agent podcasts — built for scanning in a few seconds each morning before a commute.

**Live:** https://podcast-landing-xi.vercel.app

## What it does

- Lists 11 curated AI podcasts (agents, model reviews & benchmarks, open-source releases, tech companies/products)
- For each show, fetches the **2 latest episodes** from its public RSS feed
- Every episode shows: relative publish date, title, short excerpt (truncated + 2-line clamped), a **Play** button (streams the MP3) and a **Download** icon button (saves the MP3)
- Show artwork icons are pulled from each feed's `itunes:image` (falls back to a 🎤 placeholder when a feed carries no artwork)
- 100% free listening — no premium or paid subscription required by any listed show

## Stack

Plain static files + one serverless function. No build step, no framework.

| File | Purpose |
|------|---------|
| `index.html` | Entire frontend — HTML, CSS (dark theme, responsive) and vanilla JS in one file |
| `api/episodes.js` | Vercel serverless function (ESM) that fetches all RSS feeds server-side, parses them without external deps, and returns JSON |
| `vercel.json` | Vercel project config: static file serving first, `/api/episodes` route, SPA fallback |
| `package.json` | Marks the project as `type: module` so the function stays ESM |

### Why a serverless proxy instead of client-side RSS fetching?

Most podcast hosts don't send CORS headers, so a browser can't fetch their feeds directly. The proxy also:

- **Caches results in memory for 2 hours** (`CACHE_TTL`), so page loads are fast and feeds aren't hammered
- Sends `Cache-Control: public, max-age=7200, stale-while-revalidate=86400` so Vercel's edge can serve repeated hits
- Sets a descriptive `User-Agent` per podcast-directory etiquette
- Never lets one broken feed take down the page — errors are returned per-show and rendered as a small red pill

## RSS parsing

`api/episodes.js` contains a small hand-rolled parser (no `xml2js`/`fast-xml-parser` dependency):

1. Strips CDATA wrappers
2. Splits `<item>` blocks by string indexing (robust against namespaced attributes)
3. Extracts `title`, `description` (tags stripped, entities decoded), `pubDate`, and the audio URL from `<enclosure>` or `<media:content>`
4. Sorts by `pubDate` descending, keeps the 2 newest
5. Channel artwork is read from `<itunes:image href>` with a fallback to `<image><url>`

## Editing the show list

Both lists are defined in the code:

- **Landing page shows** — edit the `SHOWS` array at the top of `api/episodes.js`. Each entry: `id`, `name`, `rss`, `theme`. Requirements for a new show:
  - public RSS feed (no auth/paywall)
  - each `<item>` carries an `<enclosure>` (or `media:content`) MP3 — the page's Play/Download buttons depend on it
- **Excluded from the page** (kept for reference): *Agentic Pod* and *Models & Agents* — their feeds have no audio enclosure (YouTube/Spotify only or unverifiable)

After editing, redeploy (see below). Changes appear after the 2-hour cache expires, or immediately if the function container recycles.

## Deploy

```bash
cd podcast-landing
vercel --prod        # deploys to production alias podcast-landing-xi.vercel.app
```

Requires the Vercel CLI (`npm i -g vercel`) and an account. The project is under the `metrofxs-projects` team with **Deployment Protection disabled**, so it's world-readable.

### Custom domain (optional, not yet configured)

To serve it from `metromini.net`:

```bash
vercel domains add metromini.net   # or add via Vercel dashboard → Project → Domains
```

Then point DNS per Vercel's instructions (typically an `A` record to `76.76.21.21` and/or a `CNAME` to `cname.vercel-dns.com`). Vercel issues TLS automatically.

## Design decisions

- **2 episodes per show** — enough choice, small enough to scan; matches the "pick one easily in the morning" goal
- **Mobile-first layout** — episode cards stack below 640px, sit side-by-side above it
- **Excerpts are truncated twice** — server keeps full text, client slices to ~180 chars on a word boundary *and* CSS clamps to 2 lines, so long feeds never break the grid
- **Relative dates** ("1d ago") — more useful than calendar dates for "what's fresh?"
- **No dependencies** — zero npm packages; deployable as-is, trivial to audit or fork

## Similar lists

The research notes behind the show selection live in the author's Obsidian vault (`00-inbox/Podcast List - AI Agents & Models.md`).

## License

MIT — do whatever.
