# Pagedrop: scan with your phone, the PDF lands on your PC

> **Kickoff prompt (paste into Claude Code, opened in this folder):**
> Read CLAUDE.md and PROJECT.md fully. First, check the competition listed in PROJECT.md and write docs/COMPETITION.md. If something already does exactly this well, stop and tell me. Otherwise, set up the private repo and CI as CLAUDE.md says, turn the v1 scope into GitHub issues, and do the risk spikes first. If a spike shows the idea can't work well, stop and tell me. If not, build v1 issue by issue, following every rule. When v1 is done, give me a short report.

## The idea

1. Open Pagedrop in the browser on your PC. It shows a QR code.
2. Scan the QR code with your phone. A page opens; no app needed.
3. Take photos of your documents.
4. Each photo goes straight to the PC over a direct, encrypted connection.
5. On the PC, Pagedrop finds the page edges, straightens the page and makes it look like a clean scan. You check it, then download a searchable PDF.

There's no app on either side and no account. The files never touch a server.

## Who it's for and the pain

Anyone who needs a paper document on their PC: students, office workers, freelancers sending signed forms, people doing visa or job applications. Today they WhatsApp or email photos to themselves, which are compressed, crooked and full of shadows. Or they install a scanner app with ads and accounts.

These need checking before they go in any marketing:
- Microsoft retired its Lens scanner app in 2025.
- CamScanner had a malware incident in 2019.

## The hook (one tweet)

"Stop WhatsApp-ing scans to yourself. Scan with your phone, and the PDF appears on your PC in 2 seconds. No app, no account, files never leave your devices."

## Competition (check first and write docs/COMPETITION.md)

These need checking:
- **Scanner apps:** Microsoft Lens (status), Adobe Scan, CamScanner, Google Drive's scanner, and the scanner built into iPhone Notes and Files. iPhones already have a good scanner; the gap is getting the result onto a Windows PC instantly.
- **Phone-to-PC tools:** Windows Phone Link, PairDrop, Snapdrop and LocalSend (file transfer only, no scanning).

**Our angle:** phone to PC directly, with scan processing, and nothing to install.

## v1 scope

1. **Pairing.** The PC page shows a QR code. The code links to the phone page with a one-time session ID, and the encryption key sits in the URL fragment, so the server never sees it. The phone and PC connect through WebRTC with a small signaling relay. The data goes peer-to-peer over the local network.
2. **Capture on the phone.**
   - Use the native camera through `<input type="file" accept="image/*" capture="environment">` for full-resolution photos. A live camera view with an edge overlay is optional; measure both.
   - Support multi-page capture, retakes and a page counter.
3. **Transfer.** Data-channel transfer with progress, chunking, resume after a drop, and a checksum per page.
4. **Processing on the PC, in Web Workers.**
   - Edge detection and perspective correction (OpenCV.js lazy-loaded, or jscanify; measure both).
   - Enhance modes: Colour, Grayscale and Black & white scan look, with shadow removal.
   - Manual corner adjustment.
5. **Page editor.** Thumbnails; drag to reorder; rotate, delete and retake.
6. **Export.** A PDF via pdf-lib with an OCR text layer (tesseract.js, including Amharic). Choose page size (A4 or Letter, auto-detected). Also export as JPG or PNG, or copy an image to the clipboard.
7. **Fallback.** If peer-to-peer fails (phone on mobile data, a guest network, a strict NAT), send through an end-to-end encrypted relay with automatic deletion within minutes. Or show a clear "join the same Wi-Fi" message. Decide in the spike.
8. **PWA.** Installable. Works offline after the first load, except for pairing.

## Not in v1

A desktop app that saves straight into a folder (v2), ID-card mode with both sides on one page (v2), cloud storage, accounts, and e-signing.

## Stack (suggested; check current docs)

- **Web app:** SvelteKit or Next.js on Vercel's free tier.
- **Connection:** native `RTCPeerConnection` with data channels. Signaling on a free tier: PartyKit, Cloudflare Durable Objects or Supabase Realtime. Pick the simplest that works reliably.
- **Processing:** OpenCV.js or jscanify, tesseract.js and pdf-lib, all in Web Workers (Comlink).
- **Caching:** a service worker for the heavy WASM files.

## Hard parts (spike these first)

1. **Pairing and transfer:** iPhone Safari and Android Chrome to desktop Chrome and Edge, sending ten 12 MP photos. Measure reliability and speed.
2. **Edge detection on real photos:** build a test set of 30 real photos (dark tables, shadows, curled pages, receipts) and measure success.
3. **Weight:** OpenCV.js is about 8 MB. Lazy-load and cache it, and measure time to first scan on a slow connection.

## States and edge cases

- The QR code expired.
- The phone is on mobile data.
- The connection drops mid-transfer.
- 30 or more pages.
- Low light.
- HEIC photos.
- Very large images.
- Landscape pages and long receipts.
- Two phones joining.
- The PC tab is closed or refreshed (keep the session in IndexedDB).
- Camera permission denied.
- Unsupported browser.

## Privacy and security

- Peer-to-peer and end-to-end encrypted. Documents are never stored on a server.
- No analytics on documents. It's open source so people can check.
- Write the privacy promise on the landing page in plain words, and make sure it's true.

## Performance budgets

- From the shutter press, a page appears on the PC in under 2 seconds on Wi-Fi.
- Processing takes under 1.5 seconds per page on a mid-range laptop.
- First load is under 300 KB before the heavy WASM loads lazily.

## Launch kit (drafts only, in docs/launch/)

- A 10-second GIF: the phone snaps and the PDF pops up on the PC.
- A Show HN post.
- Reddit posts for r/productivity, r/software and r/college. Check each subreddit's rules.
- Product Hunt copy and an X post.

## Definition of done

- Works from iPhone Safari and Android Chrome to Chrome, Edge and Firefox on Windows and macOS.
- At least 90% edge-detection success on the 30-photo test set.
- Peer-to-peer and fallback both work.
- Playwright tests pass (two browser contexts with a mocked camera).
- Landing page and README done, with docs/STATUS.md current.

## Shared tech with lenso

lenso also pairs a phone and a PC with a QR code and WebRTC. Reuse what makes sense, and note candidates for a shared pairing package later. Don't block v1 on it.

## Suggested v1 issues (in order)

1. Repo, CI, checks and `scripts/merge`.
2. Spike: pairing and data-channel transfer from iPhone and Android.
3. Spike: edge detection on the 30-photo set.
4. Pairing UI and QR code (expiry, re-pair).
5. Phone capture page.
6. Transfer with progress, resume and checksums.
7. Edge detection, perspective correction and corner editor.
8. Enhance filters.
9. Page editor.
10. PDF export with OCR.
11. Relay fallback or the "same Wi-Fi" message.
12. PWA and offline.
13. End-to-end tests.
14. Landing page, README and launch kit drafts.
