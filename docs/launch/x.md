# X (draft)

**Post** (attach `demo.gif`):

> I made Pagedrop: scan paper with your phone and a searchable PDF lands on your computer.
>
> No app, no account. Pages go straight from phone to PC, not through a server. Text recognition runs on your computer.
>
> Free and open source: <URL>

**Thread** (optional replies):

> 1/ How it works: your computer shows a QR code. The code holds a secret key after the #, which browsers never send to a server. Your phone and computer use it to connect directly (WebRTC) and seal everything they say.

> 2/ Pages are straightened on your computer, at their real proportions. The page finder is 6 KB of TypeScript, and it finds 34 of 36 pages on a public test set (OpenCV's usual method: 23).

> 3/ Code: <GitHub URL>. Photos where it fails are the most useful feedback.
