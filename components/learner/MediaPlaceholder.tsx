// A deterministic green "illustration" placeholder used where the live site
// shows a course/programme illustration. Day 1 has no real banner assets, so we
// render a seeded gradient. If a banner_url is supplied it is used instead.

const GRADIENTS = [
  "linear-gradient(135deg, #2f9e57 0%, #7ac67f 100%)",
  "linear-gradient(135deg, #1f9d55 0%, #4bb894 100%)",
  "linear-gradient(135deg, #3aa76d 0%, #9bd67f 100%)",
  "linear-gradient(135deg, #178048 0%, #5cbf7a 100%)",
  "linear-gradient(135deg, #279b6a 0%, #86cf6f 100%)",
];

function pick(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return GRADIENTS[h % GRADIENTS.length];
}

export default function MediaPlaceholder({
  seed,
  label,
  bannerUrl,
  className,
}: {
  seed: string;
  label?: string | null;
  bannerUrl?: string | null;
  className?: string;
}) {
  if (bannerUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={bannerUrl}
        alt=""
        className={className}
        style={{ width: "100%", height: "100%", objectFit: "cover" }}
      />
    );
  }
  return (
    <div className={className} style={{ background: pick(seed) }}>
      {label ? <span>{label}</span> : null}
    </div>
  );
}
