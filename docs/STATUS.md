# Status

Last updated: 24 December 2026.

## Positioning (decided 13 Dec 2026)

Six free web tools already do QR-paired phone-to-PC scanning with no app or account (see [COMPETITION.md](COMPETITION.md)). Pagedrop leads with what none of them offer:

1. Open source.
2. Pages go straight from phone to PC (peer-to-peer). The relay is opt-in and end-to-end encrypted, and stores nothing.
3. Searchable PDFs, including Amharic.
4. Measured scan quality on a public test set (aspect ratio, shadows).

## Done

- Competition check: [COMPETITION.md](COMPETITION.md).
- #1 Repo, CI, checks and `scripts/merge`.
- #2 Spike: pairing and transfer. Verdict **go**: in CI, every browser pair that can do WebRTC connected in 55–325 ms and moved ten 12 MP-sized photos in 1.8–5.3 s. See [spikes/01-transfer.md](spikes/01-transfer.md).

- #3 Spike: edge detection. Verdict: **own TypeScript detector, no OpenCV.js.** It finds 34/36 synthetic pages (94%) against 26/36 for jscanify's method and 23/36 for classic OpenCV, at 6 KB gzipped instead of 3.8 MB, and recovers the page's real proportions within 1%. See [spikes/02-edges.md](spikes/02-edges.md). The real-photo score is still pending.
- #4 Pairing: `/app` shows a QR code; the phone opens `/p`, which takes the code out of the address bar. One phone per session (others are turned away), codes expire after 10 minutes, a PC refresh keeps the session. Every state has its own screen; screenshots in [screenshots/](screenshots/).
- #5 Phone capture: native camera (full resolution, no permission prompt) or photo library; JPEGs sent untouched, HEIC and very large photos converted on the phone; retake, delete, page counter; pages kept on the phone until the PC has them. Capture works before the PC connects.
- #6 Transfer: the PC pulls pages from the phone over the direct link: a small preview first (a 12 MP photo shows on the PC in about 0.7 s in tests), then the full photo in chunks with backpressure, SHA-256 checked, re-fetched if damaged. After a drop the phone re-announces and only the missing bytes are sent. Pages survive a refresh on both sides (stored as ArrayBuffers so Safari Private Browsing works). Tested with 30 pages.
- #7 Straightening: pages are found and straightened in a Web Worker on the PC (12 MP in 0.8-2.0 s on this slow dev machine), at their real proportions (snapped to A4/Letter within 3%). Corner editor with drag, arrow keys, magnifier, reset and whole-photo. Pages cut off by the frame use the frame as that side. In-browser test: 5 synthetic photos, all corners within 2%.
- #8 Scan look: Colour, Grayscale, Black & white and Original. Shadows and uneven light are removed in every mode by estimating the paper colour (a closing on a small copy, so hard shadow edges leave no line) and dividing by it; B&W thresholds each pixel against its neighbourhood so faint pencil survives. One look for all pages, remembered. Known: a small grey wedge can remain where a shadow meets a page corner.
- #9 Page editor: reorder by drag and drop or with move buttons (announced to screen readers), rotate a quarter turn, delete with a 6-second undo (the phone drops the page too, even if it reconnects later), retake a page from the PC (the phone is asked and the new photo takes the same place). Tested with 30 pages.
- #10 Export: a PDF with a hidden text layer, so it can be searched and copied from, in English, Amharic or both (Tesseract runs on the PC in its own worker, from files this site serves; nothing goes to a CDN). Page size auto (A4 or Letter from the page's shape; receipts keep their length), A4 or Letter. Progress and Cancel. One page as JPG or PNG, or copied to the clipboard. The test reads the exported PDF back and finds the English sentence and an Amharic line.
- #11 Fallback: if no direct path is found within 10 seconds, both screens say so and offer two ways on: join the same Wi-Fi and try again, or use the relay. The relay carries the same transfer through the signaling server, every message sealed with the key from the QR code, so the server can't read pages and keeps none. It is only used when the person chooses it (on the PC or the phone); the choice lasts for that session, survives a PC refresh, and "Try direct again" moves back to the direct link if it now works. Limits: 1 GB and 6 hours per session, counted in storage so they hold when a room sleeps; an expired room refuses new connections. The test forces the direct link to fail and sends pages through the relay, including after a PC refresh.
- #12 Install and offline: a web app manifest with icons (Chrome reports no installability errors). A service worker caches every page and the scripts each page starts with when it installs, and caches the scan worker, PDF writer and OCR engine the first time they're used. They're kept across deploys while unchanged, because the OCR files live in a folder named for their versions. After one visit, the PC reloads offline with its pages, editing and export (searchable text included); pairing says plainly it needs the internet. First load, gzipped, measured in CI: 94 KB for `/`, 122 KB for `/app`, 108 KB for `/p` (budget 300 KB; about half is the Geist fonts).
- #13 End-to-end tests: one journey test runs the whole flow in Chromium, Firefox and WebKit. It pairs, captures with the camera and from the library, transfers, straightens, reorders, and exports a searchable PDF whose first page is the page moved there. Firefox runs it through the relay, because Playwright's Firefox can't make direct links in CI. The edge cases each have their own test: code expired, a second phone, a drop mid-photo (direct link and relay, phone side and PC side), PC refresh, relay fallback, 30 pages, offline. Writing the relay drop test found a bug: after the phone's connection dropped, a relayed session thought it was still connected and never resumed. Fixed in the same PR.
- #14 Landing page, README and launch drafts. The landing page at `/` shows the real app: its pictures are taken from the running app by `e2e/shots/landing.shots.ts`. It covers how it works, what's different, a plain "what goes where" privacy table, measured quality and an FAQ. Checked at 1440, 1024 and 390 px in both themes with no console errors, failed requests or sideways scrolling. The README covers how it works, privacy, local setup and deploy. `docs/launch/` holds a 10-second GIF recorded from the real app, plus drafts for Show HN, Reddit, Product Hunt and X. Nothing has been posted.
- CI: Playwright browsers cached, install retried when it hangs (#25).

After v1:

- #32 Clear pages. The PC has "Clear all pages", with the same 6-second undo as a single delete. The phone deletes its copies too. A delete still in its undo window is saved at once, so a refresh or a closed tab can't bring the pages back. When the PC ends the session, or the room expires, the phone deletes every photo of that session and says so ("Your photos were removed from this phone", plus how many hadn't reached the PC). When the phone opens a new session, it also deletes what older sessions left: everything once their room has closed (6 hours), and sooner if every page reached the PC and no tab still has that session open. Unsent pages of a recent session are kept, because the tab may come back and send them. The PC warns that disconnecting the phone deletes pages still on the way. The test exports, clears, undoes, clears again, then reads both browsers' storage: no page data left.
- #35 The PC page no longer scrolls sideways by 6 px at 1024 and 390 px (a crosshair poked out).
- #33 No dark line along a straightened page's edges. Found corners can sit a pixel or two outside the paper, so the outer pixels mixed in the table and shadow removal turned them into a dashed line. Each page now loses 0.4% of its long side on every edge (about 1 mm on A4, at least 2 px). On the synthetic set, 23 of the 34 found pages had dark pixels in their outer 3 px before; none do now. Corner accuracy is unchanged (still 34/36). The landing page's pictures were taken again.
- #38 and #39: the capture tests use a new pairing code each run (an old room had expired locally), and CI's browser install retry waits for a leftover apt-get instead of failing on its lock.
- The repo is public (24 Dec), after a scan of the whole history for keys and tokens (none; the only env file ever committed is `.env.example`). Going public also unblocked CI: GitHub had stopped starting jobs for the private repo over billing, and Actions is free for public repos.
- #43 MIT licence. `LICENSE` at the root, `"license": "MIT"` in every package, and a Licence section in the README. The Geist fonts now ship with the full SIL Open Font License text their licence requires (before, `OFL.txt` was a one-line note).
- #45 GitHub Pages: the web app deploys to https://ezrabuild.github.io/pagedrop/ on every push to `main`. The app works from a sub-path: links, the phone link in the QR code, images, manifest, service worker and OCR files. Checked locally from `/pagedrop/`: a real pairing, transfer and searchable PDF, installability, and offline reload. Pages can't run the signaling worker, so **pairing is off there** until it is deployed on Cloudflare. The site says so ("Pairing isn't set up on this site yet") instead of blaming the person's internet.
- #49 Ending a session now reaches the phone even if its connection blips at that moment. Before, the PC sent one sealed goodbye and closed. A WebKit run in CI showed that a phone which missed it stayed on "Reconnecting…" and kept its photos. Now the PC also tells the room server to end the room. The server closes every socket with an "ended" code and refuses reconnects, so the phone shows "Your PC ended this session" and deletes its photos once it's back. The new test keeps the phone off the server while the PC ends the session; without the fix it fails just like CI did.
- #47 Live check of https://ezrabuild.github.io/pagedrop/ (Playwright, because the Chrome extension wasn't connected): landing, `/app` and `/p` at 1440, 1024 and 390 px with no console errors or warnings, no failed requests, no sideways scrolling, and every image loaded. Chrome reports no installability errors, and the service worker's scope is `/pagedrop/`. Screenshots: `docs/screenshots/45-live-*.png`.

## Not done

- v1's 14 issues and every follow-up found so far are built.
- Pairing isn't live: the web app is on GitHub Pages, but the signaling worker needs Cloudflare, and there are no Cloudflare keys yet (see below).
- The definition-of-done items only Ezra can do are below: the real-photo score and the real-device run.

## Risks

- **Real phones are untested.** I can only run desktop browser engines. iPhone Safari, Android Chrome and desktop Firefox need the real-device run (steps in [spikes/01-transfer.md](spikes/01-transfer.md)).
- **Firefox can't be tested for direct connections in CI**: Playwright's Firefox build gathers no ICE candidates on GitHub's Linux or Windows runners (Mozilla bug 2047344). Its other tests still run.
- **Direct connections will fail** on mobile data, guest Wi-Fi and strict NATs (no TURN by design). The opt-in encrypted relay covers it, but it is only as fast as the phone's upload, and relay traffic counts against Cloudflare's free tier: 100,000 Durable Object requests a day, with incoming WebSocket messages billed 20 to 1, so a 4 MB photo (about 32 relay messages) costs about 2 requests.
- **The relay has per-session limits, not per-person limits.** Someone could open many sessions. Before launch, add a Cloudflare rate-limiting rule on the signaling route (the free plan includes one rule, counted per IP over 10 seconds).
- **Edge detection on real photos is unmeasured** until the 30 real photos are in.
- **OCR quality on real photos is unmeasured.** On a clean test page Tesseract reads English exactly; Amharic mostly, but it can confuse look-alike letters (it read ኢትዮጵያ as አትዮጵያ). The first export with text loads about 7 MB (the reader plus English; Amharic adds 2.4 MB), then the browser caches it.
- **Development machine**: slow network and CPU, so measurements that matter come from CI. On GitHub's runner a 12 MP page is found, straightened and cleaned in 0.65-0.71 s (budget 1.5 s), and shows on the PC 0.4-1.0 s after the phone has it (budget 2 s).

## What Ezra must do

- **GitHub billing**: your other private repos still can't run Actions until the payment or spending limit is fixed (Settings > Billing and plans). Pagedrop no longer needs it now that it's public.
- **Shoot 30 real test photos** into `testdata/real/` (kept out of git), as JPEG (on iPhone: Settings > Camera > Formats > Most Compatible). Mix dark and light tables, hard shadows, curled pages, receipts (some long), landscape pages, low light.
- **Run the real-device test** from iPhone Safari and Android Chrome to Chrome, Edge and Firefox on the PC: [spikes/01-transfer.md](spikes/01-transfer.md#real-device-test-ezra).
- **To turn pairing on** (the web app is already on GitHub Pages):
  - Create a free Cloudflare account. Put `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in `.env.local` (README, "Deploy"). Then I deploy the worker, set `ALLOWED_ORIGINS` to `https://ezrabuild.github.io`, and set the repository variable `PUBLIC_SIGNAL_URL` so the next Pages build has pairing.
  - The rate-limiting rule needs a domain on Cloudflare (WAF rules work per domain); without one, the per-session limits are the only guard.
- **Before posting the launch drafts**: work through the checklist in [launch/README.md](launch/README.md). Read each subreddit's rules yourself; my tools can't open Reddit.
- **Claude in Chrome** now connects, but it runs where it can't reach this machine's `localhost`, so UI checks still use Playwright screenshots (in `docs/screenshots/`). Once the site is deployed, I can check it in your browser.

## Candidates for a shared package with lenso

lenso pairs through a local Python server (aiortc) on the LAN, so no code is shared yet. If lenso ever moves to a browser receiver, `packages/pairing` (secret in the URL fragment, sealed signaling, reconnecting room client, data-channel link) is the piece to share.
