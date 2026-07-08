import Link from "next/link";
import type { ProgrammeDetail } from "@/lib/db/content";
import MediaPlaceholder from "./MediaPlaceholder";

export default function ProgramCard({ programme }: { programme: ProgrammeDetail }) {
  const codeLabel = [programme.code, programme.project_code].filter(Boolean).join(" | ");
  const href = `/programs`;

  return (
    <article className="card">
      <MediaPlaceholder
        className="card-media"
        seed={programme.slug}
        label={programme.code}
        bannerUrl={programme.banner_url}
      />
      <div className="card-body">
        <h3 className="card-title">{programme.title}</h3>
        {codeLabel ? <div className="card-code">{codeLabel}</div> : null}

        {programme.credentials.length > 0 ? (
          <ul className="card-includes">
            <li className="label">Includes the following micro-credentials:</li>
            {programme.credentials.map((c) => (
              <li key={c.id} className="item">
                {c.title}
              </li>
            ))}
          </ul>
        ) : (
          <p className="card-org">No published micro-credentials yet.</p>
        )}

        <div className="card-actions">
          <a href="#" className="btn btn-primary">
            Enrol →
          </a>
          <Link href={href} className="link-more">
            More info →
          </Link>
        </div>
      </div>
    </article>
  );
}
