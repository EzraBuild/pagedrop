# Status

Last updated: 13 December 2026.

## Positioning (decided 13 Dec 2026)

Six free web tools already do QR-paired phone-to-PC scanning with no app or account (see [COMPETITION.md](COMPETITION.md)). Pagedrop leads with what none of them offer:

1. Open source.
2. Pages go straight from phone to PC (peer-to-peer). The relay is opt-in and end-to-end encrypted, and stores nothing.
3. Searchable PDFs, including Amharic.
4. Measured scan quality on a public test set (aspect ratio, shadows).

## Done

- Competition check: [COMPETITION.md](COMPETITION.md).
- Private repo, `v1` milestone, 14 issues in build order.
- #1 Repo, CI, checks and `scripts/merge` (in review).

## Not done

- #2 to #14. See the [v1 milestone](https://github.com/EzraBuild/pagedrop/milestone/1).

## Risks

- Real phones: I can only test with desktop browser engines (Chromium, Firefox, WebKit). iPhone Safari and Android Chrome need a real-device run.
- Direct connections on some networks (guest Wi-Fi, mobile data, strict NAT) will fail; the opt-in relay covers that.

## What Ezra must do

- Shoot 30 real test photos into `testdata/real/` (kept out of git). Mix: dark and light tables, hard shadows, curled pages, receipts (some long), landscape pages, low light.
- Later: run the real-device test from iPhone and Android (steps will be in `docs/spikes/01-transfer.md`).
- Before going public: pick an open-source licence, create a free Cloudflare account for the signaling server, and approve deploys.

## Candidates for a shared package with lenso

lenso pairs through a local Python server (aiortc) on the LAN, so no code is shared yet. If lenso ever moves to a browser receiver, Pagedrop's pairing code (QR with a secret in the URL fragment, encrypted signaling, data channel) is the candidate to extract into a shared package.
