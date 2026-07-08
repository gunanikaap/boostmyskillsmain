import { listPublishedProgrammes } from "@/lib/db/content";
import ProgramCard from "@/components/learner/ProgramCard";

export const dynamic = "force-dynamic";

export default async function ProgramsPage() {
  const programmes = await listPublishedProgrammes();

  return (
    <>
      <div className="container page-intro">
        <p className="eyebrow">Catalogue</p>
        <h1 className="page-title">Micro-programmes</h1>
        <p className="page-sub">
          Each micro-programme aggregates a set of related micro-credentials.
        </p>
      </div>

      <div className="container">
        {programmes.length === 0 ? (
          <div className="notice">No published micro-programmes are available yet.</div>
        ) : (
          <div className="grid cols-2">
            {programmes.map((programme) => (
              <ProgramCard key={programme.id} programme={programme} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
