# Spike: pairing and data-channel transfer

Issue #2. Question: can a phone browser and a PC browser pair through a QR code and move ten 12 MP photos directly, fast and reliably?

## How it works

```text
PC tab                         signaling worker                    phone tab
  secret = 16 random bytes        (Durable Object per room)
  QR: …/phone#<secret> ──────── scanned ─────────────────────────▶  reads #secret
  room = HKDF(secret,"room-id")                                     same room, same key
  key  = HKDF(secret,"aes-gcm-key")
  join room (host) ────────────▶  forwards sealed bytes  ◀──────── join room (guest)
                                  sees: room ID, peer IDs,          "hello" (sealed)
                                  sizes and timing. Never the
  offer (sealed) ─────────────▶   secret, key, SDP or files. ─────▶ answer (sealed)
  ◀═══════════════ WebRTC data channel, DTLS, direct over the LAN ═══════════════▶
                       photos: 64 KiB chunks, backpressure, SHA-256 per file
```

- The secret never leaves the two devices: it sits in the URL fragment, which browsers don't send to servers.
- Signaling messages are sealed with AES-GCM using a key derived from the secret, with the direction bound in, so the server can't read, swap or reflect them. Because the offer and answer are sealed, the server can't replace the DTLS fingerprints, so it can't sit in the middle of the direct connection.
- The worker stores nothing. It forwards frames between sockets in one room, caps a room at 6 sockets and 1 GB, and closes rooms after 6 hours.

## Results: browser engines on one machine

Ten photo-sized files per run (3.5–5 MB each, 42 MB in total, like ten 12 MP JPEGs), three runs per pair, on GitHub's runners (`.github/workflows/spike.yml`). The phone side uses Playwright's device emulation (iPhone 15 on WebKit, Pixel 7 on Chromium). Times are from the first byte sent to the PC confirming the checksum.

**Linux runner**

| Phone → PC | Runs OK | Connect (median) | Path | 10 photos (median) | Throughput | Per photo (median) |
|---|---|---|---|---|---|---|
| iPhone (WebKit) → Chrome/Edge (Chromium) | 3/3 | 103 ms | host ↔ host | 1.8 s | 24.5 MB/s | 175 ms |
| Android (Chromium) → Chrome/Edge (Chromium) | 3/3 | 55 ms | host ↔ host | 3.2 s | 13.9 MB/s | 138 ms |
| iPhone (WebKit) → Firefox | 0/3 | – | – | – | – | – |
| Android (Chromium) → Firefox | 0/3 | – | – | – | – | – |

**Windows runner**

| Phone → PC | Runs OK | Connect (median) | Path | 10 photos (median) | Throughput | Per photo (median) |
|---|---|---|---|---|---|---|
| Android (Chromium) → Chrome/Edge (Chromium) | 3/3 | 325 ms | host ↔ host | 5.3 s | 8.1 MB/s | 461 ms |
| iPhone (WebKit) → Chrome/Edge (Chromium) | 0/3 | – | – | – | – | – |
| iPhone (WebKit) → Firefox | 0/3 | – | – | – | – | – |
| Android (Chromium) → Firefox | 0/3 | – | – | – | – | – |

What the zeros are:

- **Firefox (both runners)**: Playwright's Firefox build gathers no ICE candidates at all, so there is nothing to connect to. The diagnostics on the lab pages show only the end-of-candidates marker on both sides. This matches Mozilla bug 2047344 (no candidates on hosts without an IPv6 default route, reported with Playwright's Firefox); giving the runner an IPv6 route didn't fix it and broke WebKit, so it was reverted. Release Firefox handles data-channel-only connections (PairDrop and Snapdrop depend on it), so desktop Firefox is checked in the real-device run and skipped in CI.
- **WebKit on Windows**: Playwright's Windows WebKit build fails the same way. Real iPhones run Safari on iOS, which the Linux WebKit run stands in for.

Other observations:

- The first photo from Chromium is slower (1.5–2 s) while the SCTP congestion window ramps up; later photos take 0.14–0.25 s.
- 64 KiB chunks were accepted by every engine that connected.
- Two contexts of the same browser on Chromium and WebKit pass in the regular browser tests on every PR.

## Results: real phones

Not run yet. Needs Ezra's phones (see below).

## Real-device test (Ezra)

1. On the PC, on the same Wi-Fi as the phone: `pnpm install`, then `pnpm dev:lan`.
2. The terminal prints a Network address such as `https://10.4.118.162:5173`. Open `https://<that address>/lab/transfer` in Chrome on the PC. Accept the certificate warning (it's a throwaway local certificate).
3. Scan the QR code with the phone. Accept the same warning on the phone.
4. When the phone says "Connected", tap "Photos to send" and pick ten photos taken with the camera.
5. Note the line under "Connected in … ms · path …" and the total line ("10 photos, … MB in … ms"). Screenshot both screens.
6. Repeat with: iPhone Safari, Android Chrome; PC Chrome, Edge, Firefox (Firefox can't be tested in CI, so this is its only check). Then once with the phone on mobile data (Wi-Fi off) to see the direct connection fail.

Windows may ask to allow Node.js through the firewall the first time; allow it on private networks.

## Verdict

**Go.** Direct transfer between browsers works and is fast: every pair whose test browser can do WebRTC networking connected in every run, in 55–325 ms, and moved ten 12 MP-sized photos in 1.8–5.3 s, about 0.14–0.46 s per photo. That leaves plenty of room in the 2-second shutter-to-PC budget, especially with a small preview sent first.

What this does not prove yet, and what follows from it:

- **Real phones and real Wi-Fi are still untested.** Phone Wi-Fi is slower than a runner's loopback; at a realistic 5–10 MB/s a 4 MB photo takes 0.4–0.8 s. The real-device run above closes this, and it is the only check for desktop Firefox.
- **There is no TURN server, by design**, so a direct path fails on mobile data, guest Wi-Fi with client isolation, or a strict NAT. That case gets the opt-in, end-to-end encrypted relay (#11), which also covers anyone whose browser can't connect directly.
- **The signaling worker sees metadata only:** room IDs, peer IDs, message sizes and timing.
