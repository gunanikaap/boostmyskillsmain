// Renders the card/hero image inside a pale-green .image_wrapper (matches the
// live res4city theme). Uses the DB banner_url when present; otherwise leaves
// the pale-green wrapper (the theme's empty-image treatment) — no invented art.

export default function MediaPlaceholder({
  bannerUrl,
  alt,
}: {
  bannerUrl?: string | null;
  alt?: string;
}) {
  if (!bannerUrl) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={bannerUrl} alt={alt ?? ""} />
  );
}
