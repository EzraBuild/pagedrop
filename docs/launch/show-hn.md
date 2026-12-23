# Show HN (draft)

**Title** (80 characters max):

> Show HN: Pagedrop – scan with your phone, get a searchable PDF on your PC, P2P

**URL:** `<URL>`

**Text:**

> I made Pagedrop because I kept emailing myself photos of paper. You open it on your computer, scan the QR code with your phone, and take photos. Each page goes straight to the computer over WebRTC, gets straightened and cleaned up there, and exports as a searchable PDF. No app, no account.
>
> Several free sites already do the QR trick. What I tried to do differently:
>
> - Pages go phone to PC directly. The QR code holds a random key in the URL fragment, so the server never sees it. The signaling server only forwards messages sealed with a key derived from it (HKDF, AES-GCM). If no direct path exists (mobile data, guest Wi-Fi; there's no TURN), it says so and lets you opt into a relay that carries the same sealed messages and stores nothing.
> - Page detection is about 6 KB of plain TypeScript, not OpenCV.js (3.8 MB). On a synthetic test set that runs in CI, it finds 34 of 36 pages with every corner within 2% of the page diagonal. jscanify's method gets 26/36 and the classic OpenCV contour approach 23/36. The aspect ratio comes from the camera geometry, so A4 comes out as A4. The two misses are curled pages. A real-photo set is next.
> - OCR is Tesseract (tesseract.js) in a worker, in English and Amharic, served from the same site. The text layer is invisible, so you can search and copy in the PDF.
> - It works offline after the first visit (except pairing). The first load is about 120 KB, and the OCR engine loads only when you first export text.
>
> Code: `<GitHub URL>`. I'd love feedback on photos where it fails to find the page. Those go straight into the test set.

## First comment (optional, technical)

> A few details for the curious:
>
> - The transfer is pull-based. The PC asks for a small preview first, then the full photo in chunks with backpressure. Each part is checked with SHA-256 and resumed from the byte where it stopped. Pages wait in IndexedDB on the phone until the PC confirms them.
> - Shadow removal estimates the paper's colour with a morphological closing on a small copy, then divides by it. Black and white uses an adaptive threshold, so faint pencil survives.
> - Browser tests run the whole flow (pair, capture, transfer, straighten, reorder, export, then check the PDF's text) in Chromium, Firefox and WebKit. Firefox goes through the relay, because Playwright's Firefox gathers no ICE candidates on CI runners.
