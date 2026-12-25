# Pagedrop

Scan with your phone and the PDF lands on your PC. No app, no account, and your pages go straight from phone to PC.

- **Straight from phone to PC.** Pages travel over a direct, encrypted WebRTC link between your two devices. If a direct link isn't possible (mobile data, guest Wi-Fi), you can choose an end-to-end encrypted relay.
- **Searchable PDFs.** Text recognition (Tesseract) runs on your computer as part of the export, so you can search and copy text in the PDF.
- **Clean scans.** Pages are found, straightened to their real proportions, and cleaned of shadows on your computer. Colour, grayscale, black and white, or original.
- **Measured quality.** Page finding is tested on a public synthetic set in every build. See [docs/spikes/02-edges.md](docs/spikes/02-edges.md).
- **Installable and offline.** After the first visit, the computer opens, edits and exports offline. Pairing needs the internet.

## How it works

```mermaid
sequenceDiagram
    participant Phone
    participant Server as Pairing server (Cloudflare Worker)
    participant PC
    PC->>PC: make a random 16-byte key; show it in a QR code (/p#key)
    Phone->>Phone: scan; the key stays in the URL fragment, never sent
    Phone->>Server: join room = HKDF(key)
    PC->>Server: join the same room
    Phone-->>PC: WebRTC setup, sealed with AES-GCM (key from HKDF)
    Phone->>PC: pages over the direct data channel (DTLS)
    Note over Phone,PC: no direct path? with consent, the same<br/>sealed messages go through the server instead
```

1. The PC creates a 16-byte secret and shows `https://<site>/p#<secret>` as a QR code. Browsers never send the part after `#` to a server.
2. Both devices derive a room ID and an AES-GCM key from the secret (HKDF-SHA256). They meet in that room on the signaling server, a Cloudflare Durable Object that forwards sealed messages and keeps none.
3. They set up a WebRTC data channel, using public STUN servers to find a path. No TURN.
4. The PC pulls pages from the phone: a small preview first, then the full photo in chunks, each part checked with SHA-256 and resumed from the last byte after a drop. Pages wait on the phone (IndexedDB) until the PC has them.
5. On the PC, a Web Worker finds the page edges, straightens the page (the aspect ratio comes from the camera geometry), and removes shadows.
6. Export builds the PDF with pdf-lib and lays Tesseract's invisible text over each page. Tesseract runs in its own worker, from files this site serves.

If no direct link forms within 10 seconds, both screens say so and offer two ways on: join the same Wi-Fi, or use the relay. The relay carries the same transfer as sealed room messages. It is limited to 1 GB and 6 hours per session.

## Privacy

| What | Where it goes | Who can see it |
|---|---|---|
| Your pages | Straight from phone to PC over WebRTC | Only your two devices |
| The key | In the QR code's URL fragment, never sent to a server | Only your two devices |
| Pairing | The signaling server sees a room ID derived from the key, sealed setup messages, and your IP addresses. It keeps no messages; a room only stores a byte count and an "expired" flag, deleted a day after it closes | The server, which can't read the messages |
| Finding a path | Public STUN servers (Cloudflare, Google) | They see your IP address |
| The relay (opt-in) | Sealed pages through the signaling server; nothing stored | Only your two devices can read them |
| Downloads | The app (about 120 KB gzipped), and the OCR engine (about 7 MB, more for a second language) the first time you export text. All from the same site | No CDNs, no analytics, no cookies |
| Storage | IndexedDB on the PC until you delete a page or clear them all (the phone deletes its copies too). The phone deletes the session's photos when the session ends, and anything an older session left once its room has closed | Only you |

## Repository

```text
apps/
  web/        SvelteKit app (static): landing /, PC /app, phone /p, service worker
  signal/     Cloudflare Worker + Durable Object: rooms, sealed forwarding, relay limits
packages/
  pairing/    secret, HKDF, sealed room client, WebRTC link, transfer protocol, relay transport
  scan/       page detection, aspect ratio, warp, shadow removal, rotation (plain TypeScript)
docs/         brief, status, competition, spikes, screenshots, launch drafts
```

## Run it locally

Needs Node 22.17 or newer and pnpm 10.

```sh
pnpm install
pnpm dev          # signaling worker on :8787 and the web app on :5173 (/signal is proxied)
```

Open http://localhost:5173/app. To pair a real phone on your network, WebCrypto needs HTTPS:

```sh
pnpm dev:lan      # self-signed HTTPS on your LAN; accept the warning on the phone
```

### Checks

```sh
pnpm check                         # typecheck, lint, format, unit tests
pnpm --filter @pagedrop/web test:e2e   # browser tests: Chromium, Firefox, WebKit
pnpm --filter @pagedrop/web size   # first-load budget (after `pnpm build`)
pnpm --filter @pagedrop/scan eval  # edge detection on real photos in testdata/real/ (not in git)
```

## Deploy

Pagedrop is two pieces: the signaling worker and the static web app.

1. **Signaling worker** (Cloudflare Workers free plan).
   - Put `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in `.env.local`. Create the token from the "Edit Cloudflare Workers" template.
   - Set `ALLOWED_ORIGINS` in `apps/signal/wrangler.jsonc` to the web app's origin, e.g. `https://pagedrop.example`. It is `*` for development.
   - Run `pnpm --filter @pagedrop/signal deploy`.
   - Add a rate-limiting rule on the worker's route. The free plan includes one, counted per IP.
2. **Web app.** Build it with the worker's address:

   ```sh
   PUBLIC_SIGNAL_URL=wss://pagedrop-signal.<account>.workers.dev pnpm build
   ```

   Then host `apps/web/build/` on any static host (Cloudflare Pages works). Serve `/app` from `app.html` and `/p` from `p.html`. Most static hosts do this for you.

   To serve it from a sub-path, set `BASE_PATH` at build time (e.g. `BASE_PATH=/pagedrop`). A build with `PUBLIC_SIGNAL_URL=off` has no pairing and says so on screen.

### GitHub Pages

`.github/workflows/pages.yml` builds and deploys the web app to `https://<owner>.github.io/pagedrop/` on every push to `main`. Pages hosts static files only, so pairing stays off until the signaling worker is deployed. Then set the repository variable `PUBLIC_SIGNAL_URL` (Settings > Secrets and variables > Actions > Variables) to its `wss://` address, add the Pages origin to the worker's `ALLOWED_ORIGINS`, and run the workflow again.

## Status

See [docs/STATUS.md](docs/STATUS.md) for what's done, what's risky, and what's next.

## Licence

[MIT](LICENSE). Parts that come from elsewhere keep their own licences:

- Geist and Geist Mono fonts (`apps/web/src/lib/assets/fonts/`): SIL Open Font License 1.1, full text in [OFL.txt](apps/web/src/lib/assets/fonts/OFL.txt).
- The OCR engine ([tesseract.js](https://github.com/naptha/tesseract.js), Apache 2.0) and its language data ([tessdata_best](https://github.com/tesseract-ocr/tessdata_best), Apache 2.0) are installed from npm and copied into the build. They aren't in this repository.
- Libraries installed from npm carry their own licences (pdf-lib: MIT).
