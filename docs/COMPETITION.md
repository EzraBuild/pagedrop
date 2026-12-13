# Competition

Checked on 13 December 2026. Sources are linked at the end. Claims from vendor pages are marked as claims; things I tried myself are marked as tested.

## Verdict

**The core promise is already taken.** "Open a page on your PC, scan a QR code, take photos in the phone browser, a straightened PDF appears on the PC, no app, no account" is offered today by at least six free web tools. The closest, **Scan to PC** (scanpdftopc.vercel.app), matches Pagedrop's design almost point for point, including the key in the URL fragment, end-to-end encryption, a one-time QR code and automatic deletion. I tested it end to end and it works.

What is still open for Pagedrop is narrow:

1. **No server at all.** Every tool with scan processing sends files through a server (Scan to PC encrypts them first, so the server can't read them). Only EssentialPDFTool is peer-to-peer, and it has no scan processing.
2. **Searchable PDF in the same flow.** None of the paired web tools adds an OCR text layer as part of the scan. PrintFriendly and EssentialPDFTool send you to a separate OCR tool. Nobody offers Amharic.
3. **Open source.** None of the paired web tools says it is open source. The open-source scanners on GitHub are single-device PWAs with no phone-to-PC pairing.
4. **Scan quality.** Unproven either way. On one synthetic photo, Scan to PC straightened the page but squashed an A4 page to almost square and left the shadow edge as a dark band. One synthetic photo is not a benchmark.

The hook "No app, no account" is no longer a differentiator. Only "files never leave your devices", "searchable" and "open source" are.

## The closest competitor: Scan to PC (tested)

[scanpdftopc.vercel.app](https://scanpdftopc.vercel.app/), by an independent product designer. Free, no ads, no account. Its security page was updated on 11 December 2026, so it is actively maintained.

How it works (from its own pages):
- The PC page shows a QR code. The link carries a session ID and an AES-256-GCM key in the URL fragment, "the part of the link that browsers never send to a server".
- The QR code works once. The PC shows "A phone wants to connect" with Allow and Block; Block makes a new code and key.
- The phone trims and straightens each photo, can rotate, crop, sharpen and switch to black and white, and builds the PDF on the phone. Up to 30 pages and 25 MB per PDF.
- The PDF is encrypted on the phone, uploaded, and shown on the PC. The PC can preview, reorder, delete pages and merge several PDFs.
- Files are deleted after 2 hours, or at once with Delete now. Analytics are opt-in.

What I tested (desktop Chrome standing in for the phone, one synthetic photo of an A4 page on a dark table with uneven light and a hard shadow):
- Pairing, approval, capture, PDF build and transfer all worked. The PDF appeared on the PC tab within a few seconds.
- The page edges were found and the perspective was corrected.
- The A4 portrait page came out nearly square, so the text is squashed. The page's real aspect ratio was not recovered.
- The shadow was lightened but its edge stayed as a dark diagonal band.
- No OCR text layer. No JPG or PNG export from the PC side.

Screenshot of its output: [competition/scan-to-pc-output.png](competition/scan-to-pc-output.png).

## Other browser-to-browser scan tools

| Tool | Pairing | Transfer | Scan processing | OCR | Account / limits |
|---|---|---|---|---|---|
| [PrintFriendly Scan to PDF](https://www.printfriendly.com/pdf-tools/scan-to-pdf) | QR, single-use session | Through its servers, deleted within 48 h | Edge detection and straightening; adjust edges and reorder | Separate OCR tool | Free account needed to download the PDF |
| [OneClickPDF](https://www.oneclickpdf.net/tools/scan) | QR | Server relay, kept up to 10 min | Auto edges, manual corners, perspective; Original, Grayscale, B&W, Enhanced | Not stated | Free, no signup claimed |
| [PDF Techno](https://www.pdftechno.com/scan-to-pdf) | QR | Pages "stream to your computer live"; HTTPS; architecture not stated | Auto edges with drag handles; Color, Grayscale, B&W; reorder, rotate | Not stated | Free tier "limited to a few pages"; paid upgrades |
| [WeScanTransfer](https://www.wescantransfer.com/phone-scanner-to-pdf) | QR | Realtime channel through its servers, deleted after 24 h | Auto edges, B&W cleanup, multi-page | Not stated | Free, no signup; "Pro" planned |
| [EssentialPDFTool](https://essentialpdftool.in/tools/qr-scan-to-pdf) | QR | **Peer-to-peer** via PeerJS (WebRTC), TURN relay if needed | Not stated | Separate tool | Free, no account |
| [ScanToDesk](https://scantodesk.com/) | QR | HTTPS through its servers | Not stated | Not stated | **Needs a desktop install**; free 3 docs/day, Pro $4.99/month |

All of these are vendor claims except where I note testing above. None says it is open source.

## Scanner apps (what PROJECT.md listed)

- **Microsoft Lens:** announced for retirement in August 2025; retired from devices from 9 January 2026 and unsupported after 9 February 2026, now gone from both stores. Microsoft points users to the OneDrive app's scanner (saves to the cloud) or the Microsoft 365 Copilot app. **PROJECT.md says "retired its Lens scanner app in 2025": that is wrong.** Correct wording: "Microsoft announced in 2025 that it would retire Lens, and it was retired in early 2026."
- **CamScanner:** confirmed. In August 2019 Kaspersky found a Trojan dropper in the Android app, delivered through a third-party advertising library. Google removed the app from Google Play, and it came back after the developer removed the ad SDK. Fair wording: "In 2019 a malicious ad library was found in CamScanner's Android app and Google pulled it from the Play Store."
- **Adobe Scan:** good scanner, needs an app; since January 2026 free OCR covers only the first 5 pages of a scan (Premium raises it). Getting the file to a PC still means email, cloud or a share link.
- **Google Drive scanner (Android):** good edge detection, filters and cleanup; saves to Google Drive, so the document goes to the cloud.
- **iPhone Notes and Files scanners:** excellent and built in. The gap PROJECT.md names is real: moving the result to a Windows PC still means AirDrop-less workarounds (email, iCloud, a transfer tool).

## Phone-to-PC transfer tools (no scanning)

- **Windows Phone Link:** Android photos show up on the PC, and it can copy text out of a photo (OCR). iPhone file sharing was still rolling out to Windows Insiders in 2026. No document scanning, no perspective correction, Windows only.
- **PairDrop:** open-source (GPL-3.0) browser tool, a fork of Snapdrop; peer-to-peer with a relay fallback. File transfer only.
- **Snapdrop:** the snapdrop.net site now belongs to LimeWire; its blog recommends scanning with Notes or Google Drive and then transferring. File transfer only.
- **LocalSend:** popular open-source native app (install on both sides). File transfer only.

## Open-source scanners (no pairing)

Single-device browser scanners exist with the same stack Pagedrop planned (OpenCV.js or jscanify, pdf-lib, tesseract.js): for example scanner-pwa, Papyr, OpDiScan and cam-scanner on GitHub, plus the jscanify library. None pairs a phone with a PC.

## What this means for Pagedrop

If Pagedrop goes ahead, the pitch has to lead with what nobody else offers, not with "no app, no account":

- "Open source, and your pages never touch a server" (peer-to-peer; the fallback would also be encrypted, like Scan to PC).
- "Searchable PDFs, including Amharic."
- A measured quality bar (aspect ratio, shadow removal) that beats the tools above on a public test set.

## Sources

- [Scan to PC](https://scanpdftopc.vercel.app/) and its [security page](https://scanpdftopc.vercel.app/security)
- [PrintFriendly Scan to PDF](https://www.printfriendly.com/pdf-tools/scan-to-pdf)
- [OneClickPDF scan](https://www.oneclickpdf.net/tools/scan)
- [PDF Techno scan to PDF](https://www.pdftechno.com/scan-to-pdf)
- [WeScanTransfer](https://www.wescantransfer.com/phone-scanner-to-pdf)
- [EssentialPDFTool QR scan to PDF](https://essentialpdftool.in/tools/qr-scan-to-pdf)
- [ScanToDesk](https://scantodesk.com/)
- [Microsoft: Retirement of Microsoft Lens](https://support.microsoft.com/en-us/lens/)
- [TechCrunch: RIP Microsoft Lens (Aug 2025)](https://techcrunch.com/2025/08/08/rip-microsoft-lens-a-simple-little-app-thats-getting-replaced-by-ai/)
- [Neowin: Microsoft Lens has been retired](https://www.neowin.net/news/microsoft-lens-has-been-retired/)
- [Kaspersky: CamScanner malicious Android app](https://www.kaspersky.com/blog/camscanner-malicious-android-app/28156/)
- [Securelist: Dropper in Google Play](https://securelist.com/dropper-in-google-play/92496)
- [Wikipedia: CamScanner](https://en.wikipedia.org/wiki/CamScanner)
- [Adobe Scan Android release notes](https://www.adobe.com/go/scan-android-release-notes)
- [Microsoft Q&A: Phone Link iPhone file sharing](https://learn.microsoft.com/en-us/answers/questions/2338274/(article)
- [GSMArena: Phone Link text extract](https://m.gsmarena.com/microsoft_phone_link_text_extract_feature_now_rolling_out_globally_-news-63380.php)
- [PairDrop README](https://github.com/schlagmichdoch/Pairdrop)
- [Snapdrop blog: scan documents and move them to a PC](https://snapdrop.net/blog/scan-documents-phone-pc-online-forms/)
- [scanner-pwa](https://github.com/IgorINByte/scanner-pwa), [Papyr](https://github.com/RealMudasirabbas/papyr), [OpDiScan](https://github.com/jhnbrd/OpDiScan), [jscanify](https://colonelparrot.github.io/jscanify/)
