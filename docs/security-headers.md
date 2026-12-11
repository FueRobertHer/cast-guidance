# Security headers (SEC-001)

Cast Guidance is a static, local-first PWA. These response headers add
defense in depth on top of the app-level `{@link}` protocol allow-list
(`src/lib/url.ts`) and import validation.

## Where they live

- **`vercel.json` is the source of truth.** Vercel serves the app and applies
  the `headers` block there to every path (`"source": "/(.*)"`). Vercel ignores
  `public/_headers`.
- **`public/_headers`** carries the same headers for hosts that read that file
  (Cloudflare Pages, Netlify). Vite copies it into `dist/`.
- `src/app/securityHeaders.test.ts` fails if the two files differ, so change
  both together.

## Headers

| Header | Value | Why |
|---|---|---|
| `X-Content-Type-Options` | `nosniff` | Stop MIME sniffing of responses. |
| `X-Frame-Options` | `DENY` | No framing (legacy backstop for `frame-ancestors`). |
| `Referrer-Policy` | `no-referrer` | Never leak the URL to third parties. |
| `Permissions-Policy` | disables camera/mic/geolocation/payment/usb/sensors | The app uses none of them. |
| `Cross-Origin-Opener-Policy` | `same-origin` | A cross-origin window the app opens, or that opens it, gets no handle on it. The app opens no popups, and its outside links already use `noopener`. |
| `Content-Security-Policy` | see below | Constrain what can load, run, and connect. |

`Strict-Transport-Security` is not set here: Vercel sends
`max-age=63072000; includeSubDomains; preload` on its own domains, and the
whole `.app` top-level domain is on the browsers' preload list. A custom domain would need its
own decision (and so would the hosts that read `public/_headers`).

## The enforced CSP

```
default-src 'self';
base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self';
img-src 'self' data:;
font-src 'self';
style-src 'self' 'unsafe-inline';   /* index.html boot splash and vaul's runtime <style> */
script-src 'self';
worker-src 'self';                   /* the search worker and the service worker */
manifest-src 'self';
connect-src 'self'
  https://cdn.jsdelivr.net https://raw.githubusercontent.com   /* data mirror and homebrew URL import */
  https://api.github.com                                       /* release list, what a release changed */
  https://gist.githubusercontent.com                           /* homebrew URL import */
```

What each directive was checked against in the built `dist/`:

- **Scripts:** `index.html` has no inline script (the test checks the source,
  and the build adds only `src=` module scripts). The one classic script,
  `/theme-boot.js`, sets the colour theme before first paint (DS-001); it is a
  same-origin file for this reason, since an inline one would need a hash or
  `'unsafe-inline'`. There is no `eval` or `new Function` in the bundle.
  A build with `VITE_ANALYTICS=vercel` adds Vercel Web Analytics, which loads
  `/_vercel/insights/script.js` and reports to `/_vercel/insights/*`, both
  same-origin; the default build has neither.
- **Workers:** the search worker is `/assets/search.worker-*.js` and the
  service worker is `/sw.js`, which imports `/workbox-*.js`. Nothing builds a
  worker from a `blob:` URL, so `blob:` is gone from `worker-src`.
- **Styles:** `index.html` carries an inline `<style>` for the pre-hydration
  boot splash, and vaul inserts a `<style>` element at runtime; both need
  `'unsafe-inline'`. React `style={}` props go through the CSSOM and do not.
- **Fonts:** every typeface is self-hosted from an `@fontsource` package, so
  `font-src 'self'` covers them all. Four (Literata, Atkinson Hyperlegible
  Next, Alegreya, Inter) are imported in `src/main.tsx` and precached. The
  other seven (EB Garamond, Fraunces, Lexend, OpenDyslexic, JetBrains Mono,
  Cinzel, IM Fell English) are the font library: `src/theme/libraryFaces.ts`
  imports their Latin `.woff2` files with `?url`, and
  `src/theme/libraryFonts.ts` adds them with the FontFace API only when a
  theme names one. They are fetched from `/assets/` on the same origin, so
  the policy needed no change.
- **Images:** `img-src 'self' data:` carries three things. Same-origin files:
  `favicon.svg` and the PWA icons under `/icons/`. Character portraits
  (`src/lib/avatar.ts`): a raster `data:image/(jpeg|png|webp);base64,` URL of
  at most 64,000 characters, stored on the character and shown in an `<img>` on
  the roster, the sheet header and Build; SVG and external image URLs are
  refused there. And the decor textures (`src/styles/decor.css`): two small
  `data:image/svg+xml` noise images used as CSS backgrounds. Removing `data:`
  would break both portraits and textures.
- **Downloads** use a `blob:` URL on an anchor, which CSP does not govern.

### Connect hosts

| Origin | Used by |
|---|---|
| `https://cdn.jsdelivr.net` | data mirror, first choice (`ENDPOINTS` in `src/data5e/config.ts`), and homebrew URL import |
| `https://raw.githubusercontent.com` | data mirror fallback, and homebrew URL import |
| `https://api.github.com` | compatible release list (`TAGS_API_URL`), and the files an update changed (`COMPARE_API_URL`) |
| `https://gist.githubusercontent.com` | homebrew URL import |

Homebrew URL import fetches only from `HOMEBREW_FETCH_ORIGINS` in
`src/features/homebrew/homebrewUrl.ts`: raw GitHub files, gists, and jsDelivr.
It checks a URL before making any request (https only, no credentials, origin
compared exactly), rewrites `github.com/.../blob/...` and `.../raw/...` page
links and `gist.github.com/.../raw/...` links to the raw host, and answers any
other URL with guidance: a link to open the file, and the file import, which
works for any source. A GitHub page that is not a single file (a repository,
folder, or gist page) is answered with a pointer to the file's Raw button.

### Adding a host

1. Add the origin where the code that contacts it gets it from:
   `src/data5e/config.ts` for data, `HOMEBREW_FETCH_ORIGINS` for homebrew.
2. Add it to `connect-src` in `vercel.json` **and** `public/_headers`.
3. Run `bunx vitest run src/app/securityHeaders.test.ts`. It compares
   `connect-src` exactly against the origins built from those constants, and
   scans production source for literal `http(s)://` and `ws(s)://` URLs that
   are neither in `connect-src` nor listed in `NON_CONNECT_ORIGINS`, with a
   reason, as never fetched.

The scan reads literal URLs only, so **every host the app contacts must appear
in the source as a literal** (`'https://host/...'` or `` `https://host/${path}` ``).
A scheme followed directly by a template placeholder or a closing quote, as in
`` `https://${host}` `` or `'https://' + host`, fails the scan, because the
host could be anything. Comments that start a line (`// ...`, and `/* ... */`
blocks opened at the start of a line) are skipped, so documentation can cite
URLs freely; a URL in a trailing comment after code is still scanned, so move
it to its own comment line.

## Why the policy is shaped this way

Homebrew and 5etools data are rendered as text and sanitized links; nothing in
them can run script, so the CSP is not what stands between untrusted content
and code execution. `script-src 'self'` is a backstop for a rendering bug.

A closed `connect-src` matters mainly against a compromised dependency: code
that does run in the page could otherwise send characters and homebrew
anywhere. Allowing `https:` for the convenience of importing homebrew from any
site would give that up, so the import has a short host list instead and the
file import covers the rest.

## Header changes reach installed copies only through an update

The service worker answers navigations with the precached `index.html`, and
the cached response keeps the headers it was fetched with, CSP included. A
precached file is only refetched when its revision changes, so the build writes
a digest of the `vercel.json` headers into `index.html`
(`<meta name="cg-headers">`, from `src/app/headersMeta.ts`). Any header change
changes the file and its revision.

That cuts both ways for a **rollback**: reverting a bad policy means a new
deploy, and installed copies keep the old policy until the player accepts the
update prompt (or every tab closes and the new service worker takes over).
Vercel's instant rollback to an older deployment is no faster: its `sw.js`
differs from the one installed, so it too arrives as an update the player has
to accept.

## Vercel preview deployments

Vercel injects its preview toolbar (`vercel.live` scripts) into preview
deployments. The enforced policy blocks it, so previews show CSP errors in the
console and no toolbar. Do not widen the production policy for it; turn the
toolbar off in the project settings or ignore those errors on previews.

## Verifying

- Locally: `bun run build`, serve `dist/` with the `vercel.json` headers, and
  watch for `securitypolicyviolation` events through a cold load, a data
  download, a search, a homebrew import in the Workshop, and a service worker install.
- In production: `curl -sI https://<prod-domain>/ | grep -i '^content-security-policy:'`
  should print the policy above, and the browser console should stay free of
  CSP errors through the same session.

### Production checks

- **2026-12-11, `cast-guidance.vercel.app`** (deployment of `001f659`): the
  root, `/manifest.webmanifest` and a hashed file under `/assets/` all served
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, the `Permissions-Policy` above, the CSP
  exactly as `vercel.json` gives it, and `Strict-Transport-Security:
  max-age=63072000; includeSubDomains; preload` (from Vercel). No
  `Cross-Origin-Opener-Policy`: the change that recorded this adds it. A cold
  Chromium session (service worker install, the whole data download, a search,
  a homebrew file import in the Workshop, a reload under the service worker)
  saw no `securitypolicyviolation` event, no console error and no failed
  request. It contacted `cdn.jsdelivr.net` and `api.github.com` besides the
  app's own origin.

## Applying on other hosts

- **Cloudflare Pages / Netlify:** `public/_headers` is picked up automatically.
- **nginx:** `add_header <Name> "<value>" always;` per header in the server block.
