# Launch kit (drafts)

**Nothing here has been posted.** These are drafts for Ezra to edit and post himself.

| File | What |
|---|---|
| [demo.gif](demo.gif) | 10 seconds, recorded from the real app: the phone takes two photos, the PC straightens them, the searchable PDF appears |
| [show-hn.md](show-hn.md) | Show HN post and a first comment |
| [reddit.md](reddit.md) | r/productivity, r/software, r/college |
| [product-hunt.md](product-hunt.md) | Name, tagline, description, first comment, gallery |
| [x.md](x.md) | One post and a short thread |

Regenerate the GIF after UI changes: `pnpm --filter @pagedrop/web exec playwright test --project=shots e2e/shots/demo.shots.ts`.

## Before posting anything

- [ ] Pick an open-source licence and add `LICENSE`. Until then, "open source" in these drafts and on the landing page isn't true.
- [ ] Make the GitHub repo public.
- [ ] Deploy the signaling worker and the web app (README, "Deploy"). Set `ALLOWED_ORIGINS`. Add the Cloudflare rate-limiting rule.
- [ ] Replace every `<URL>` with the live address.
- [ ] Do the real-device run (iPhone Safari and Android Chrome, to Chrome, Edge and Firefox). The drafts say it's made for these, not that it was tested on them.
- [ ] Optional but strong for HN: shoot the 30 real photos and publish the real-photo score next to the synthetic one.
- [ ] **Read each subreddit's rules before posting.** My tools can't open Reddit, so the Reddit drafts are not checked against any rules. Check self-promotion rules, required flair, and whether tools may only go in a weekly thread.
- [ ] Post as yourself and say you made it.
