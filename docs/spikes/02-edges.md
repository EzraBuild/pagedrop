# Spike: finding page edges in the browser

Issue #3. Question: can we find the page and straighten it well enough, without a heavy download?

## Method

- **Detectors compared**
  - **Pagedrop** (`packages/scan`): plain TypeScript, no WASM. Colour-aware gradients on a 640 px copy; candidate quads from oriented Hough lines (strongest lines, plus the outermost line in each direction) and from the brightest low-colour region; each quad scored on how consistently all four sides sit on a same-polarity edge (paper brighter than background), how much of the frame it fills, and inside/outside contrast; the best quads snapped to edge pixels with line fits, then each corner re-fitted from short pieces of its two sides.
  - **jscanify's method** on OpenCV.js 5.0: Canny(50, 200), 3×3 blur, Otsu, largest contour, then each corner is the contour point farthest from the centre in its quadrant. Reimplemented line for line from jscanify 1.4.3's `findPaperContour` and `getCornerPoints` (the package itself pulls in native `canvas` and `jsdom`).
  - **Classic OpenCV**: resize to 500 px, grey, blur 5×5, Canny(75, 200), first contour that `approxPolyDP` (2% of the perimeter) reduces to four points.
- **Success**: every detected corner within 2% of the page diagonal of the true corner.
- **Synthetic set** (CI, `packages/scan/src/synthetic.ts`): 36 generated photos with exact corners: dark tables, hard shadows with uneven light, curled pages, receipts (80 mm wide, up to 360 mm long), landscape pages, low light with noise, white page on a white table, and a busy desk with straight lines that aren't the page.
- **Real set**: 30 photos from Ezra's phone (dark and light tables, shadows, curls, receipts, landscape, low light). Pending: the photos aren't in yet.

## Results: synthetic set

| Detector | Found | Dark table | Shadow | Curled | Receipt | Landscape | Low light | White table | Busy desk | Median time* | Download (gzip) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Pagedrop | **34/36 (94%)** | 6/6 | 6/6 | 2/4 | 4/4 | 4/4 | 4/4 | 4/4 | 4/4 | 124 ms | **6.0 KB** |
| jscanify method | 26/36 (72%) | 6/6 | 5/6 | 3/4 | 3/4 | 4/4 | 4/4 | 0/4 | 1/4 | 53 ms | 3.76 MB |
| Classic OpenCV | 23/36 (64%) | 6/6 | 4/6 | 3/4 | 4/4 | 4/4 | 1/4 | 0/4 | 1/4 | 20 ms | 3.76 MB |

\* 1600 × 1200 photos, Node, on this development machine, which benchmarks about 20× slower than a typical laptop for plain JavaScript loops. The comparison between detectors holds; absolute times are measured again in CI and in the browser in #7.

- When Pagedrop finds the page, the median corner error is 0.17% of the diagonal (90th percentile 0.27%).
- Its two misses are curled pages where the bottom edge bows by 2.5–3.5% of the page height: a straight-line fit lands the corner 2.7–3.4% away. A per-side curve fit is the fix to try in #7 once real curled photos show how pages actually bend.
- OpenCV's methods fail on a white page on a white table (0/4) and on a desk with other straight edges (1/4), the cases people hit at an office desk.

## Page proportions

Straightening needs the page's real width-to-height ratio, which the photo distorts. `estimateAspect` recovers it from the four corners with the camera geometry (Zhang & He, 2007). In tests with A4, Letter and an 80 mm receipt tilted 25–40°, it lands within 1% of the true ratio, and always closer than the plain side-length ratio. This is the defect seen in Scan to PC (an A4 page came out nearly square).

## Weight and time to first scan

- OpenCV.js 5.0: 13.3 MB raw, 3.76 MB gzipped. At 1.6 Mbit/s that is about 19 s before the first page can be processed, plus WASM compile time.
- Pagedrop detector: 13.7 KB minified, 6.0 KB gzipped, loaded with the page-processing worker. No WASM, nothing extra to cache.

## Verdict

Use the TypeScript detector for v1 and drop OpenCV.js. It finds more pages on the synthetic set (94% against 72%), is about 630× smaller, and keeps the first-load budget easy. The open risk is real photos: the 90% target counts only on Ezra's 30-photo set, run with `pnpm --filter @pagedrop/scan eval` once the photos are in `testdata/real/`.

## Run it

- Synthetic set (runs in CI with every PR, fails under 90%): `pnpm --filter @pagedrop/scan test`. Overlays of any misses land in `packages/scan/.eval-out/synthetic/` (truth in green, detection in red).
- OpenCV comparison and the real photos: `pnpm --filter @pagedrop/scan eval`. Real photos are read from `testdata/real/*.jpg`; results, overlays and a contact sheet go to `packages/scan/.eval-out/real/`. With corner annotations in `testdata/real/annotations.json` the run scores itself.
