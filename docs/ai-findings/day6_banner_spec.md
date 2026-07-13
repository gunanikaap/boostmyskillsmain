# Day 6 — Banner Image Spec (temporary)

Status: **temporary / Day 6**. The user-stories document (US-A-03) records the banner
specification as an open item — *"Banner image specification — US-A-03 needs concrete
dimensions/format/size limits for both MC and MP banners. To be confirmed with Gunanika based on
the design/build approach."* This note pins down what Day 6 actually enforces so the behaviour is
unambiguous. **Final pixel dimensions remain pending design approval.**

## What is enforced today

| Rule | Value | Enforced where |
| --- | --- | --- |
| Allowed formats | JPEG, PNG, WEBP | `lib/admin/content/validators.ts` (`BANNER_CONTENT_TYPES`) |
| Maximum size | **2 MB** (2,097,152 bytes) | `lib/admin/content/validators.ts` (`BANNER_MAX_BYTES`) |
| Content verification | Magic bytes must match the declared type | `sniffImageType()` / `validateBanner()` |
| Storage policy | **public** | `lib/storage/filePolicy.ts` (`banner` file class) |
| Storage key | `public/banner/<uuid>-<sanitised-name>` | `lib/storage/filePolicy.ts` (`buildObjectKey`) |
| Metadata | `files` row (storage_key, public_url, content_type, byte_size) | `lib/storage/fileMetadata.ts` |
| Node reference | `content_nodes.metadata.bannerFileId` + `content_nodes.banner_url` | `lib/admin/content/bannerUpload.ts` |
| Orientation | Landscape recommended | UI hint only (not enforced) |
| Dimensions | **Not enforced — pending design approval** | — |

## The 2 MB decision

`lib/storage/filePolicy.ts` already defined a `banner` file class with a **5 MB** cap. The Day 6
spec (Step 9) asks for "a conservative size limit, for example 2 MB or the existing configured
limit".

5 MB is not conservative for a catalogue banner, so Day 6 enforces **2 MB in the admin banner
service** and leaves `filePolicy.ts` untouched at 5 MB as a defence-in-depth backstop. Two
consequences worth being explicit about:

- The admin path can never store a banner larger than 2 MB — `validateBanner()` runs before
  `putObject()` is ever called.
- `filePolicy.ts` was not weakened or edited. It remains the storage layer's own floor, and it still
  independently rejects anything over 5 MB or outside the image allowlist, for any future caller.

If design later asks for a different limit, change `BANNER_MAX_BYTES` in
`lib/admin/content/validators.ts`. The pure check suite (`tests/admin-content.check.mjs`) asserts
the boundary at exactly 2 MB and one byte over, so a change there fails loudly rather than silently.

## Why the declared Content-Type is not trusted

A browser's `Content-Type` on a multipart upload is an **assertion by the client**, not evidence. An
executable renamed to `logo.png` is submitted as `image/png`, and an SVG (which can carry
`onload="alert(1)"`) would be a stored-XSS vector if it were ever served from our origin.

So the upload is accepted only when the declared type **and the actual leading bytes agree**:

| Format | Magic bytes checked |
| --- | --- |
| JPEG | `FF D8 FF` |
| PNG | `89 50 4E 47 0D 0A 1A 0A` |
| WEBP | `RIFF` … `WEBP` (bytes 0–3 and 8–11) |

Anything else — including SVG, GIF, PDF and any executable — is rejected with
`content_mismatch` or `content_type_not_allowed`. The sniffed type (never the claimed one) is what
gets persisted to `files.content_type`.

Beyond that, the serving route (`app/local-storage/[...key]/route.ts`) will only ever emit one of
the three image content types and sets `X-Content-Type-Options: nosniff`, so even a hypothetical
bad object could not be rendered as markup.

## Storage key safety

The raw uploaded filename is **never** the storage key. `buildObjectKey()` produces:

```
public/banner/<random-uuid>-<sanitised-filename>
```

`sanitizeFilename()` strips any directory component, allows only `[A-Za-z0-9._-]`, drops leading
dots and caps the length; `assertSafeKey()` then rejects `..`, backslashes, leading `/`, control
characters and drive-letter/scheme prefixes. The integration suite uploads a banner named
`../../etc/passwd.png` and asserts the resulting key contains neither `..` nor `etc/passwd`.

## How a banner reaches the learner

1. `uploadBanner()` validates, then calls the storage adapter's `putObject()`.
2. The adapter writes the object under `LOCAL_STORAGE_ROOT` and inserts the `files` row, returning a
   public URL of the form `/local-storage/public/banner/<uuid>-<name>.png`.
3. `uploadBanner()` records **both** `content_nodes.metadata.bannerFileId` (the durable link to the
   file row) **and** `content_nodes.banner_url` (the rendered URL).
4. The learner cards render it with no component change at all: `CourseCard`, `ProgramCard` and
   `MediaPlaceholder` already read `banner_url`, and `banner_url` is already in the `NODE_COLUMNS`
   select list in `lib/db/content.ts`.

### The serving route (new in Day 6)

Before Day 6 nothing served `/local-storage/*` — an uploaded banner would have been stored correctly
and then **404'd in the browser**. (This was a known hole: *"No local serving route for public or
signed URLs was found"* — `day3_codex_review.md:121`.) Day 6 adds
`app/local-storage/[...key]/route.ts`, which serves an object only when **all four** hold:

1. the key starts with `public/` — private objects (reading PDFs, OLX archives, certificate PDFs)
   live under the same root and are never served here;
2. `resolveObjectPath()` re-runs the traversal checks, so nothing can escape the storage root;
3. the key exists as a **non-deleted row in `files`** — bytes on disk that were never registered, or
   were soft-deleted, are not served;
4. the stored content type is one of the three allowed image types.

An unknown key, a private key, a deleted file and a disallowed type all return the **same** 404.

With `STORAGE_PROVIDER=s3` the route stands down (the bucket serves its own objects).

## Failure behaviour

A rejected or failed banner upload **never damages the content**. Validation runs before any write,
and the node's `banner_url` / `metadata` are only updated after the object is successfully stored.
A credential whose banner upload fails keeps whatever banner it had (usually none) and stays exactly
as it was — the admin sees a safe message and can retry. Storage errors are surfaced by `code` only;
no filesystem path, stack trace or internal detail reaches the browser.

## No banner? A placeholder renders.

`banner_url` is nullable and most content has none. The learner UI already handles this:
`MediaPlaceholder` returns `null` and the theme's pale-green `.image_wrapper` shows through, while
the credential and programme detail pages render an empty `.course_img` block tinted with
`var(--tint)`. No invented artwork, no broken-image icon. The admin edit page shows an explicit
"No banner uploaded" placeholder.

## Deliberately not done today

- No image processing: no resizing, cropping, re-encoding or thumbnail generation. That would need a
  new dependency (e.g. `sharp`), and dependencies require explicit approval.
- No dimension or aspect-ratio enforcement — pending design.
- No banner deletion/replacement UI beyond uploading a new one (the old `files` row is retained; the
  storage layer's soft-delete is not wired to an admin control).
- Backblaze B2 / S3 is untouched. The S3 provider remains a stub that throws `not_configured`; Day 6
  runs on the local provider, which Step 9 explicitly permits.
