import type { ProgrammeDetail } from "@/lib/db/content";
import MediaPlaceholder from "./MediaPlaceholder";
import { ArrowRight } from "./icons";

// Markup mirrors res4city programs-item.new.production.html:
// image_wrapper > card_body(title, code, "Includes...", list) > Enrol button.
export default function ProgramCard({ programme }: { programme: ProgrammeDetail }) {
  const codeLabel = [programme.code, programme.project_code].filter(Boolean).join(" | ");

  return (
    <article className="card program-card" aria-label={programme.title}>
      <div className="image_wrapper">
        <MediaPlaceholder bannerUrl={programme.banner_url} alt={programme.title} />
      </div>
      <div className="card_body">
        <h4 className="card_header">{programme.title}</h4>
        {codeLabel ? <p className="card_detail_header code-line">{codeLabel}</p> : null}

        {programme.credentials.length > 0 ? (
          <>
            <p className="card_detail_header">Includes the following micro-credentials:</p>
            <ul className="card_detail_list">
              {programme.credentials.map((c) => (
                <li key={c.id} className="card_detail_list_item">
                  {c.title}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="card_detail_header">No published micro-credentials yet.</p>
        )}

        <div className="program-card-btns">
          <a href="#" className="pill">
            Enrol
            <ArrowRight size={16} />
          </a>
        </div>
      </div>
    </article>
  );
}
