import type { Metadata } from "next";
import { listPublishedProgrammes } from "@/lib/db/content";
import ProgramCard from "@/components/learner/ProgramCard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Micro-programmes | BoostMySkills",
};

// Mirrors res4city programs-items.html: "Catalogue" eyebrow + "Micro-programmes".
export default async function ProgramsPage() {
  const programmes = await listPublishedProgrammes();

  return (
    <div className="container">
      <section className="programs_section">
        <div className="page-head">
          <span className="eyebrow">Catalogue</span>
          <h1 className="page-title">Micro-programmes</h1>
        </div>

        {programmes.length === 0 ? (
          <div className="notice">No published micro-programmes are available yet.</div>
        ) : (
          <div className="r4c-micro-programs">
            {programmes.map((programme) => (
              <ProgramCard key={programme.id} programme={programme} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
