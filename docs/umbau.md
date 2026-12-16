# Rework: boards, invites, colours

Agreed concept for the next rework, written as the brief for a fresh session. Nothing in here is implemented yet, unless listed under "Starting point".

## Starting point

Commit `e51efe3` has: self-service *sessions* (`server/sessions.js`, `?s=<key>`), a start page (`client/start.html`), a join dialog, the old main board behind `?k=<invite-key>`, `make share` with a Cloudflare tunnel, Dockerfile and GitHub workflows. The repository is public. Private GitHub-hosted Actions minutes are exhausted on the account, which is one reason it is public.

The session concept is being replaced. Delete what the new model makes obsolete instead of building around it. Keep what carries over: per-unit Store + Hub, quotas, expiry, the look of the start page, the brand on the canvas, the board menu (rename/delete on row hover), mobile layout.

## Model

- **There are only boards.** No sessions containing boards, no `?k=`, no main board.
- **Two views:** the board list (start page) and the board.
- A board has two seats. **Access belongs to browsers**: a browser that is in holds a long random token. No secret in the URL, nothing to type.
- Later, OIDC may replace the browser token. Not part of this work.

## Name and colour

- Asked once, on the very first visit (name + one of the person colours). Carried into every board.
- Both can be changed at any time.
- There is no per-board join dialog.

## Board list

- "New board" is a row in the same list as the existing boards (first or last), slightly emphasised. No big button next to a plain list.
- Every board row shows its size class and lifetime with the existing icons (bars + clock / infinity; infinity about the same size as the other icons).
- A "Join" row to enter invite icons.
- **Admin lock: small, in a corner, not a prominent feature.** Admin password (`TWINE_ADMIN`) + Enter only *unlocks*; it must not create anything. Unlocked: all permanent boards on the server are listed and can be opened, and "New board" creates a permanent one.

## Board kinds

| | Small | Permanent |
|---|---|---|
| Created by | anyone | admin only |
| Size | 2 MB | 50 MB |
| Lifetime | deleted after 7 days without a visit | never |
| Invites | Live | Live or Open |

## Invites

Started from the empty seat at the top right of the board. The server picks the icons, out of 24. Single use; failed attempts are rate limited.

| | Icons | Valid | Owner confirms |
|---|---|---|---|
| **Live** | 3 | 5 minutes | yes: "<name> wants in ✓ ✕", with the guest's name and colour |
| **Open** | 5 | until redeemed or revoked | no; owner sees "<name> joined" |

The same mechanism adds a second device of the same person. Accepted trade-off: a guest who clears their browser must be invited again.

## Colours

Groups are separated by lightness/chroma, colours within a group by hue (think minimum distance, as in Hamming codes). Define in OKLCH, store as fixed values; nothing is computed at runtime.

- **App**, fixed: orange (brand, accent) and grey (base tone). No setting for accent or base tone. The red-orange arc belongs to the app and to warnings.
- **Card kinds**, fixed, same for everyone, light and vivid, clearly different hues (no two greens). Starting values: statement `oklch(.66 .15 255)`, question `oklch(.78 .15 85)`, request `oklch(.68 .19 355)`, agreement `oklch(.72 .13 175)`.
- **Persons**, 6 choices, deep and saturated, from yellow over green, blue and violet to pink. **No red, no wine, no brown, no grey**, and no free colour picker that would allow them. Do keep pink/purple options. Starting values, to be tuned on the real board: ochre `oklch(.55 .11 95)`, moss `oklch(.53 .15 140)`, petrol `oklch(.48 .10 215)`, blue `oklch(.45 .17 265)`, violet `oklch(.47 .21 300)`, berry `oklch(.50 .19 345)`.
- **Surfaces** (section and card backgrounds, highlights, reference lines): pale tints, same for everyone. Replaces the separate highlighter and background palettes. A card's default background is a pale tint of its author's colour.
- **Display rule:** everybody sees everybody in the colour that person chose. Only if both persons chose the same colour, each viewer sees themselves in it and the other person in the opposite colour of the six (index + 3). Purely client-side.
- Drop the unused `RK` palette.

## Later, not now

- Themes (pastel, dark, cyberpunk, ...): a theme is one complete set of values for the groups above, following the same rules. Keep the colours in one place so this stays easy.
- OIDC / real accounts.

## Order of work

1. Implement the above locally. Migrate or deliberately keep a copy of existing data in `data/` (old main board in `twine.json`, sessions in `data/sessions/`); do not silently drop it.
2. Robs uses it locally until it feels right.
3. Only then deploy to `twine.robschwe.de` (Hetzner, k3s + Traefik + Let's Encrypt, config in `~/projects/HomePlattform/homelab-k8s`; wildcard DNS already points there). Needs: volume on `/data`, exactly 1 replica, `TWINE_ADMIN` as a secret (a longer one than the local test password), `TWINE_TRUST_PROXY=1`, no forward-auth on the ingress. Then a tile on the homepage.
4. After the deploy works, remove `make share`, `scripts/share.sh` and everything Cloudflare.
