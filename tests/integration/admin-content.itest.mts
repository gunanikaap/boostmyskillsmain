// tests/integration/admin-content.itest.mts
// Day 6 — admin content CRUD, publish/hide/unhide, banners, audit.
//
// Drives the REAL production services (lib/admin/content/*) against the real
// database, and asserts learner visibility through the REAL catalogue queries
// (lib/db/content.ts), so admin state changes and learner visibility can never
// disagree in this suite the way they could if it re-implemented either side.
//
// Run with: node --env-file=.env.local --import tsx tests/integration/admin-content.itest.mts

import { randomUUID } from "node:crypto";
import { check, closePool, createFixture, section, summarize } from "./harness.mts";
import { query } from "@/lib/db/pool";
import { withTransaction } from "@/lib/db/tx";
import { recordAuditEvent } from "@/lib/admin/content/audit";
import {
  getPublishedCredentialBySlug,
  getPublishedProgrammeBySlug,
  listPublishedCredentials,
  listPublishedProgrammes,
} from "@/lib/db/content";
import { createProject, getAdminProject, listAdminProjects, updateProject } from "@/lib/admin/content/projects";
import {
  createCredential,
  getAdminCredential,
  listAdminCredentials,
  updateCredential,
} from "@/lib/admin/content/credentials";
import {
  createProgramme,
  getAdminProgramme,
  setProgrammeCredentials,
  updateProgramme,
} from "@/lib/admin/content/programmes";
import {
  hideNode,
  publishNode,
  unhideNode,
  getPublishReadiness,
} from "@/lib/admin/content/publishing";
import { uploadBanner } from "@/lib/admin/content/bannerUpload";
import { performCreateProject, type AdminActionDeps } from "@/lib/admin/content/adminActions";
import { enrollUserInProgramme } from "@/lib/enrollments/enrollInProgramme";
import { issueCertificateIfEligible } from "@/lib/certificates/issue";

// Minimal real image payloads (header bytes are what the server sniffs).
const PNG_BYTES = new Uint8Array(64);
PNG_BYTES.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
const EXE_BYTES = new Uint8Array(64);
EXE_BYTES.set([0x4d, 0x5a, 0x90, 0x00], 0);

async function main(): Promise<void> {
  const fx = await createFixture();
  const tag = fx.tag;

  // Actors. The admin is created here; the learners come from the fixture.
  const adminId = randomUUID();
  const inactiveAdminId = randomUUID();
  await query(
    `INSERT INTO users (id, email, display_name, role, is_active) VALUES
       ($1, $2, 'IT Admin', 'admin', true),
       ($3, $4, 'IT Inactive Admin', 'admin', false)`,
    [adminId, `it-admin-${tag}@boostmyskills.test`, inactiveAdminId, `it-inactive-${tag}@boostmyskills.test`],
  );

  const createdNodeIds: string[] = [];
  const createdFileIds: string[] = [];

  try {
    // -----------------------------------------------------------------------
    section("Authorization — only an active admin may mutate (tests 30, 31, 59):");

    const anonProject = await createProject(null, { title: `Anon ${tag}` });
    check("anonymous CANNOT create a Project", !anonProject.ok && anonProject.code === "forbidden");

    const learnerProject = await createProject(fx.learnerId, { title: `Learner ${tag}` });
    check("a learner CANNOT create a Project", !learnerProject.ok && learnerProject.code === "forbidden");

    const inactiveProject = await createProject(inactiveAdminId, { title: `Inactive ${tag}` });
    check(
      "an INACTIVE admin CANNOT create a Project",
      !inactiveProject.ok && inactiveProject.code === "forbidden",
    );

    const bogusProject = await createProject("not-a-uuid", { title: `Bogus ${tag}` });
    check(
      "a malformed actor id is refused (no DB error leaks)",
      !bogusProject.ok && bogusProject.code === "forbidden",
    );

    const learnerList = await listAdminCredentials(fx.learnerId);
    check("a learner CANNOT list admin credentials", !learnerList.ok && learnerList.code === "forbidden");

    const learnerPublish = await publishNode(fx.learnerId, "credential", fx.credentialId);
    check("a learner CANNOT publish", !learnerPublish.ok && learnerPublish.code === "forbidden");

    const learnerHide = await hideNode(fx.learnerId, "credential", fx.credentialId);
    check("a learner CANNOT hide", !learnerHide.ok && learnerHide.code === "forbidden");

    const anonBanner = await uploadBanner(null, {
      nodeType: "credential",
      nodeId: fx.credentialId,
      filename: "x.png",
      contentType: "image/png",
      bytes: PNG_BYTES,
    });
    check("anonymous CANNOT upload a banner", !anonBanner.ok && anonBanner.code === "forbidden");

    // The learner's own row is untouched by any of the above.
    const stillLearner = await query<{ role: string }>(`SELECT role FROM users WHERE id = $1`, [
      fx.learnerId,
    ]);
    check("a refused mutation did not alter the learner's role", stillLearner[0].role === "learner");

    // -----------------------------------------------------------------------
    section("requireAdmin() is reached server-side by the action layer (test 59):");

    let guardCalled = 0;
    const spyDeps: AdminActionDeps = {
      requireAdmin: async () => {
        guardCalled++;
        return {
          id: adminId,
          email: `it-admin-${tag}@boostmyskills.test`,
          displayName: "IT Admin",
          role: "admin",
          isActive: true,
          provider: "local",
        };
      },
      revalidate: () => {},
    };
    const fd = new FormData();
    fd.set("title", `Action Project ${tag}`);
    // A client trying to smuggle identity/state through the form:
    fd.set("userId", fx.learnerId);
    fd.set("actorId", fx.learnerId);
    fd.set("role", "admin");
    fd.set("publication_status", "published");
    fd.set("visibility", "visible");

    const actionResult = await performCreateProject(fd, spyDeps);
    check("the action called requireAdmin() before mutating", guardCalled === 1);
    check("the action redirected to the new project", actionResult.redirectTo.includes("/admin/projects/"));

    const smuggledId = actionResult.redirectTo.split("/admin/projects/")[1]?.split("?")[0] ?? "";
    createdNodeIds.push(smuggledId);
    const smuggled = await query<{ publication_status: string; visibility: string }>(
      `SELECT publication_status, visibility FROM content_nodes WHERE id = $1`,
      [smuggledId],
    );
    check(
      "a 'published' status posted in FormData was IGNORED (still draft)",
      smuggled[0].publication_status === "draft",
    );
    check(
      "a 'visible' visibility posted in FormData was IGNORED (still hidden)",
      smuggled[0].visibility === "hidden",
    );

    // -----------------------------------------------------------------------
    section("Project create / edit (tests 29, 32):");

    const projectResult = await createProject(adminId, {
      title: `IT Admin Project ${tag}`,
      organisation: "Res4City",
      summary: "A project made by the admin console.",
    });
    check("admin CAN create a Project", projectResult.ok);
    if (!projectResult.ok) throw new Error("project creation failed");
    const project = projectResult.value;
    createdNodeIds.push(project.id);

    check("the new Project is draft", project.publication_status === "draft");
    check("the new Project is hidden", project.visibility === "hidden");
    check("the Project slug was generated from the title", project.slug.startsWith("it-admin-project-"));

    const renamed = await updateProject(adminId, project.id, {
      title: `IT Admin Project ${tag} v2`,
      organisation: "Res4City",
      summary: "Edited.",
    });
    check("admin CAN edit a Project", renamed.ok && renamed.value.title.endsWith("v2"));
    check("editing did not publish the Project", renamed.ok && renamed.value.publication_status === "draft");

    const fetched = await getAdminProject(adminId, project.id);
    check("admin can read the Project back", fetched.ok && fetched.value.id === project.id);

    const projectList = await listAdminProjects(adminId);
    check(
      "the Project appears in the admin list (drafts included)",
      projectList.ok && projectList.value.some((p) => p.id === project.id),
    );

    // -----------------------------------------------------------------------
    section("Micro Credential create / edit (tests 33, 34, 35, 36):");

    const missingFields = await createCredential(adminId, {
      title: "",
      code: "",
      organisation: "",
      author: "",
      projectId: project.id,
      summary: "",
    });
    check(
      "required fields are enforced server-side",
      !missingFields.ok && missingFields.code === "invalid_input",
    );
    check(
      "every missing required field is reported",
      !missingFields.ok &&
        ["title", "code", "organisation", "author", "summary"].every(
          (f) => missingFields.fieldErrors?.[f] !== undefined,
        ),
    );

    const badProject = await createCredential(adminId, {
      title: `Bad ${tag}`,
      code: "MCX",
      organisation: "Res4City",
      author: "A",
      projectId: randomUUID(), // a well-formed uuid that is not a project
      summary: "x",
    });
    check("a credential cannot be linked to a non-existent Project", !badProject.ok);

    const notAProject = await createCredential(adminId, {
      title: `Bad ${tag}`,
      code: "MCX",
      organisation: "Res4City",
      author: "A",
      projectId: fx.credentialId, // a real node, but a CREDENTIAL not a project
      summary: "x",
    });
    check("a credential cannot be parented to another credential", !notAProject.ok);

    const credentialResult = await createCredential(adminId, {
      title: `IT Admin Credential ${tag}`,
      code: `MC-${tag.slice(0, 4)}`,
      organisation: "Res4City",
      author: "Dr Author",
      projectId: project.id,
      summary: "About this new micro credential.",
    });
    check("admin CAN create a Micro Credential", credentialResult.ok);
    if (!credentialResult.ok) throw new Error("credential creation failed");
    const credential = credentialResult.value;
    createdNodeIds.push(credential.id);

    check("a new Micro Credential defaults to DRAFT", credential.publication_status === "draft");
    check("a new Micro Credential defaults to hidden", credential.visibility === "hidden");
    check("the author was stored in metadata", credential.metadata.author === "Dr Author");

    const credentialDetail = await getAdminCredential(adminId, credential.id);
    check(
      "the credential is linked to its Project (contains edge)",
      credentialDetail.ok && credentialDetail.value.projectId === project.id,
    );

    const editedCredential = await updateCredential(adminId, credential.id, {
      title: `IT Admin Credential ${tag}`,
      code: `MC-${tag.slice(0, 4)}`,
      organisation: "Res4City",
      author: "Dr Author",
      projectId: project.id,
      summary: "EDITED about/context details.",
    });
    check(
      "admin CAN edit about/context details",
      editedCredential.ok && editedCredential.value.summary === "EDITED about/context details.",
    );
    check(
      "editing did not publish the credential",
      editedCredential.ok && editedCredential.value.publication_status === "draft",
    );

    // Slug uniqueness (safe, not a crash).
    const duplicate = await createCredential(adminId, {
      title: `IT Admin Credential ${tag}`, // same title -> same base slug
      code: "MC-DUP",
      organisation: "Res4City",
      author: "Dr Author",
      projectId: project.id,
      summary: "A duplicate-titled credential.",
    });
    check("a duplicate title does not fail — the slug is de-duplicated", duplicate.ok);
    if (duplicate.ok) {
      createdNodeIds.push(duplicate.value.id);
      check("the de-duplicated slug differs from the first", duplicate.value.slug !== credential.slug);
    }

    // -----------------------------------------------------------------------
    section("Publish readiness (test: publish-readiness validation):");

    const incompleteResult = await createCredential(adminId, {
      title: `Incomplete ${tag}`,
      code: "MC-INC",
      organisation: "Res4City",
      author: "A",
      projectId: project.id,
      summary: "Has everything, then we strip it.",
    });
    if (!incompleteResult.ok) throw new Error("setup failed");
    const incomplete = incompleteResult.value;
    createdNodeIds.push(incomplete.id);
    // Strip the summary directly to simulate incomplete content.
    await query(`UPDATE content_nodes SET summary = NULL, code = NULL WHERE id = $1`, [incomplete.id]);

    const readiness = await getPublishReadiness(adminId, "credential", incomplete.id);
    check("publish-readiness reports NOT ready", readiness.ok && !readiness.value.ok);
    check(
      "publish-readiness names the missing fields",
      readiness.ok && readiness.value.errors.summary !== undefined && readiness.value.errors.code !== undefined,
    );

    const refused = await publishNode(adminId, "credential", incomplete.id);
    check("publishing an incomplete credential is REFUSED", !refused.ok && refused.code === "not_publishable");

    const stillDraft = await query<{ publication_status: string }>(
      `SELECT publication_status FROM content_nodes WHERE id = $1`,
      [incomplete.id],
    );
    check("the refused publish left it draft", stillDraft[0].publication_status === "draft");

    // -----------------------------------------------------------------------
    section("Learner visibility of a draft (test 42):");

    const draftInCatalogue = await getPublishedCredentialBySlug(credential.slug);
    check("a DRAFT credential is NOT visible to learners", draftInCatalogue === null);

    const draftInList = await listPublishedCredentials();
    check(
      "a DRAFT credential is absent from the learner catalogue list",
      !draftInList.some((c) => c.id === credential.id),
    );

    // -----------------------------------------------------------------------
    section("Banner upload (tests 37, 38, 39, 40):");

    const badType = await uploadBanner(adminId, {
      nodeType: "credential",
      nodeId: credential.id,
      filename: "evil.svg",
      contentType: "image/svg+xml",
      bytes: PNG_BYTES,
    });
    check("an invalid banner TYPE is rejected", !badType.ok && badType.code === "banner_rejected");

    const disguised = await uploadBanner(adminId, {
      nodeType: "credential",
      nodeId: credential.id,
      filename: "evil.png",
      contentType: "image/png",
      bytes: EXE_BYTES, // an EXE claiming to be a PNG
    });
    check(
      "a file whose BYTES are not an image is rejected even when declared image/png",
      !disguised.ok && disguised.code === "banner_rejected",
    );

    const oversize = new Uint8Array(2 * 1024 * 1024 + 1);
    oversize.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    const tooBig = await uploadBanner(adminId, {
      nodeType: "credential",
      nodeId: credential.id,
      filename: "big.png",
      contentType: "image/png",
      bytes: oversize,
    });
    check("an OVERSIZED banner (>2 MB) is rejected", !tooBig.ok && tooBig.code === "banner_rejected");

    const noBannerYet = await query<{ banner_url: string | null }>(
      `SELECT banner_url FROM content_nodes WHERE id = $1`,
      [credential.id],
    );
    check("a rejected banner left the node unchanged (fails safe)", noBannerYet[0].banner_url === null);

    const uploaded = await uploadBanner(adminId, {
      nodeType: "credential",
      nodeId: credential.id,
      filename: "../../etc/passwd.png", // a hostile filename
      contentType: "image/png",
      bytes: PNG_BYTES,
    });
    check("admin CAN upload a valid banner", uploaded.ok);
    if (!uploaded.ok) throw new Error("banner upload failed");
    createdFileIds.push(uploaded.value.fileId);

    const fileRow = await query<{
      storage_key: string;
      public_url: string | null;
      content_type: string;
      byte_size: string | number;
      kind: string;
      node_id: string | null;
    }>(
      `SELECT storage_key, public_url, content_type, byte_size, kind, node_id
         FROM files WHERE id = $1`,
      [uploaded.value.fileId],
    );
    check("banner metadata was persisted to the files table", fileRow.length === 1);
    check("the file row records the content type", fileRow[0].content_type === "image/png");
    check("the file row records the byte size", Number(fileRow[0].byte_size) === PNG_BYTES.byteLength);
    check("the file row is bound to the node", fileRow[0].node_id === credential.id);
    check("the file kind is image", fileRow[0].kind === "image");
    check("the storage key is under public/banner/", fileRow[0].storage_key.startsWith("public/banner/"));
    check(
      "the RAW filename was not used as the storage key",
      !fileRow[0].storage_key.includes("..") && !fileRow[0].storage_key.includes("etc/passwd"),
    );
    check("a public URL was issued", (fileRow[0].public_url ?? "").startsWith("/local-storage/public/banner/"));

    const bannered = await query<{ banner_url: string | null; metadata: { bannerFileId?: string } }>(
      `SELECT banner_url, metadata FROM content_nodes WHERE id = $1`,
      [credential.id],
    );
    check("the node's banner_url was set to the public URL", bannered[0].banner_url === fileRow[0].public_url);
    check("the node's metadata.bannerFileId points at the file", bannered[0].metadata.bannerFileId === uploaded.value.fileId);

    // -----------------------------------------------------------------------
    section("Publish / hide / unhide a credential (tests 43-48, 41):");

    const published = await publishNode(adminId, "credential", credential.id);
    check("admin CAN publish a Micro Credential", published.ok);
    check("publishing sets published", published.ok && published.value.publication_status === "published");
    check("publishing sets visible", published.ok && published.value.visibility === "visible");
    check("published_at was stamped", published.ok && published.value.published_at !== null);

    // The project is still draft+hidden, so the ancestor rule must STILL hide the
    // credential. This is the ancestor-visibility invariant.
    const blockedByAncestor = await getPublishedCredentialBySlug(credential.slug);
    check(
      "a published credential under a DRAFT project is still NOT learner-visible (ancestor rule)",
      blockedByAncestor === null,
    );

    // Publish the project so the whole chain is live.
    const projectPublished = await publishNode(adminId, "project", project.id);
    check("admin CAN publish the parent Project", projectPublished.ok);

    const liveCredential = await getPublishedCredentialBySlug(credential.slug);
    check("a PUBLISHED credential (with a published ancestor) IS visible to learners", liveCredential !== null);
    check("the learner sees the banner", liveCredential?.banner_url === fileRow[0].public_url);
    check("the learner sees the title", liveCredential?.title === credential.title);
    check("the learner sees the organisation", liveCredential?.organisation === "Res4City");
    check("the learner sees the about/context", liveCredential?.summary === "EDITED about/context details.");

    const inCatalogue = await listPublishedCredentials();
    check(
      "the published credential appears in the learner catalogue",
      inCatalogue.some((c) => c.id === credential.id),
    );

    const hidden = await hideNode(adminId, "credential", credential.id);
    check("admin CAN hide a Micro Credential", hidden.ok);
    check("hiding sets visibility=hidden", hidden.ok && hidden.value.visibility === "hidden");
    check(
      "hiding PRESERVES publication_status (so unhide restores exactly)",
      hidden.ok && hidden.value.publication_status === "published",
    );

    const afterHide = await getPublishedCredentialBySlug(credential.slug);
    check("a HIDDEN credential disappears from the learner detail page immediately", afterHide === null);
    const listAfterHide = await listPublishedCredentials();
    check(
      "a HIDDEN credential disappears from the learner catalogue immediately",
      !listAfterHide.some((c) => c.id === credential.id),
    );

    const unhidden = await unhideNode(adminId, "credential", credential.id);
    check("admin CAN unhide a Micro Credential", unhidden.ok);
    const afterUnhide = await getPublishedCredentialBySlug(credential.slug);
    check("an UNHIDDEN credential reappears to learners", afterUnhide !== null);

    // -----------------------------------------------------------------------
    section("Hiding is non-destructive (tests 49, 50):");

    // Enrol the learner and issue a certificate against the FIXTURE credential
    // (which has units + a passing attempt path), then hide it.
    await query(
      `INSERT INTO enrollments (user_id, node_id, status) VALUES ($1, $2, 'active')
       ON CONFLICT (user_id, node_id) DO NOTHING`,
      [fx.learnerId, fx.credentialId],
    );
    const certRow = await query<{ id: string }>(
      `INSERT INTO certificates (user_id, node_id, status, recipient_name)
       VALUES ($1, $2, 'issued', 'IT Learner')
       RETURNING id`,
      [fx.learnerId, fx.credentialId],
    );
    const certificateId = certRow[0].id;

    const enrolBefore = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM enrollments WHERE user_id = $1 AND node_id = $2`,
      [fx.learnerId, fx.credentialId],
    );
    check("the learner is enrolled before the hide", enrolBefore[0].n === 1);

    const hideFixture = await hideNode(adminId, "credential", fx.credentialId);
    check("admin hid the enrolled credential", hideFixture.ok);

    const enrolAfter = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM enrollments WHERE user_id = $1 AND node_id = $2`,
      [fx.learnerId, fx.credentialId],
    );
    check("hiding did NOT delete the enrolment", enrolAfter[0].n === 1);

    const certAfter = await query<{ status: string; verification_uuid: string }>(
      `SELECT status, verification_uuid FROM certificates WHERE id = $1`,
      [certificateId],
    );
    check("hiding did NOT delete the issued certificate", certAfter.length === 1);
    check("the certificate is still 'issued' after the hide", certAfter[0].status === "issued");

    // Public certificate verification must keep working after a hide.
    const { getPublicCertificateViewModel } = await import("@/lib/certificates/publicView");
    const publicView = await getPublicCertificateViewModel(certAfter[0].verification_uuid);
    check("public certificate verification still works after the hide", publicView !== null);

    await unhideNode(adminId, "credential", fx.credentialId);

    // -----------------------------------------------------------------------
    section("Micro Programme create, link, order, dedup (tests 51, 52, 53):");

    const programmeResult = await createProgramme(adminId, {
      title: `IT Admin Programme ${tag}`,
      code: `MP-${tag.slice(0, 4)}`,
      organisation: "Res4City",
      summary: "About this programme.",
    });
    check("admin CAN create a Micro Programme", programmeResult.ok);
    if (!programmeResult.ok) throw new Error("programme creation failed");
    const programme = programmeResult.value;
    createdNodeIds.push(programme.id);

    check("a new Micro Programme defaults to DRAFT", programme.publication_status === "draft");
    check("a new Micro Programme defaults to hidden", programme.visibility === "hidden");

    const notReady = await getPublishReadiness(adminId, "programme", programme.id);
    check(
      "a programme with no linked credentials is not publishable",
      notReady.ok && !notReady.value.ok && notReady.value.errors.credentialIds !== undefined,
    );
    const refusedProgramme = await publishNode(adminId, "programme", programme.id);
    check(
      "publishing a programme with no credentials is REFUSED",
      !refusedProgramme.ok && refusedProgramme.code === "not_publishable",
    );

    // Link in a deliberate order, with a duplicate in the list.
    const linkOrder = [credential.id, fx.credentialId, credential.id];
    const linked = await setProgrammeCredentials(adminId, programme.id, linkOrder);
    check("admin CAN link Micro Credentials to a Micro Programme", linked.ok);
    check("duplicate ids were de-duplicated", linked.ok && linked.value.linked.length === 2);

    const links = await query<{ child_id: string; position: number }>(
      `SELECT child_id, position FROM content_links
        WHERE parent_id = $1 AND relation = 'includes' ORDER BY position`,
      [programme.id],
    );
    check("exactly two links exist (no duplicate row)", links.length === 2);
    check("link order is preserved: first is the first selected", links[0].child_id === credential.id);
    check("link order is preserved: second is the second selected", links[1].child_id === fx.credentialId);
    check("positions are 0 then 1", links[0].position === 0 && links[1].position === 1);

    // Re-linking with a swapped order must rewrite the order, not duplicate.
    const reordered = await setProgrammeCredentials(adminId, programme.id, [
      fx.credentialId,
      credential.id,
    ]);
    check("re-linking succeeds", reordered.ok);
    const links2 = await query<{ child_id: string; position: number }>(
      `SELECT child_id, position FROM content_links
        WHERE parent_id = $1 AND relation = 'includes' ORDER BY position`,
      [programme.id],
    );
    check("still exactly two links after re-linking (no duplicates)", links2.length === 2);
    check("the new order was persisted", links2[0].child_id === fx.credentialId);

    // Type-checking: a programme may only include CREDENTIALS.
    const badLink = await setProgrammeCredentials(adminId, programme.id, [project.id]);
    check("a PROJECT cannot be linked as a programme credential", !badLink.ok && badLink.code === "invalid_link");

    const unitLink = await setProgrammeCredentials(adminId, programme.id, [fx.unitIds[0]]);
    check("a UNIT cannot be linked as a programme credential", !unitLink.ok && unitLink.code === "invalid_link");

    const selfLink = await setProgrammeCredentials(adminId, programme.id, [programme.id]);
    check("a programme cannot link ITSELF", !selfLink.ok && selfLink.code === "invalid_link");

    const bogusLink = await setProgrammeCredentials(adminId, programme.id, ["not-a-uuid"]);
    check("a non-uuid credential id is refused", !bogusLink.ok);

    const linksUnchanged = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM content_links WHERE parent_id = $1 AND relation = 'includes'`,
      [programme.id],
    );
    check("the refused links did not disturb the existing links", linksUnchanged[0].n === 2);

    // -----------------------------------------------------------------------
    section("Programme publish / hide / unhide and fan-out (tests 54-58):");

    const draftProgramme = await getPublishedProgrammeBySlug(programme.slug);
    check("a DRAFT programme is NOT visible to learners", draftProgramme === null);

    const pubProgramme = await publishNode(adminId, "programme", programme.id);
    check("admin CAN publish a Micro Programme", pubProgramme.ok);

    const liveProgramme = await getPublishedProgrammeBySlug(programme.slug);
    check("a PUBLISHED programme IS visible to learners", liveProgramme !== null);
    const inProgList = await listPublishedProgrammes();
    check(
      "the published programme appears in the learner programme list",
      inProgList.some((p) => p.id === programme.id),
    );

    // Publishing the programme must NOT have published its linked credentials.
    const dupStatus = await query<{ publication_status: string }>(
      `SELECT publication_status FROM content_nodes WHERE id = $1`,
      [duplicate.ok ? duplicate.value.id : credential.id],
    );
    check(
      "publishing a programme did NOT auto-publish an unrelated draft credential",
      dupStatus[0].publication_status === "draft",
    );

    // Fan-out: only published + visible linked credentials are enrolled into.
    // Link the still-draft duplicate credential in as well.
    if (duplicate.ok) {
      await setProgrammeCredentials(adminId, programme.id, [
        credential.id, // published + visible
        fx.credentialId, // published + visible
        duplicate.value.id, // DRAFT
      ]);
    }

    const fanout = await enrollUserInProgramme(fx.otherLearnerId, programme.id);
    check("a learner can register for the published programme", fanout.ok);

    const enrolled = await query<{ node_id: string }>(
      `SELECT node_id FROM enrollments WHERE user_id = $1`,
      [fx.otherLearnerId],
    );
    const enrolledIds = enrolled.map((e) => e.node_id);
    check("fan-out enrolled the learner into the published credential", enrolledIds.includes(credential.id));
    check("fan-out enrolled the learner into the fixture credential", enrolledIds.includes(fx.credentialId));
    check(
      "fan-out did NOT enrol the learner into the DRAFT linked credential",
      duplicate.ok ? !enrolledIds.includes(duplicate.value.id) : true,
    );

    const hiddenProgramme = await hideNode(adminId, "programme", programme.id);
    check("admin CAN hide a Micro Programme", hiddenProgramme.ok);
    const afterProgHide = await getPublishedProgrammeBySlug(programme.slug);
    check("a HIDDEN programme disappears from learner pages", afterProgHide === null);
    const progListAfterHide = await listPublishedProgrammes();
    check(
      "a HIDDEN programme disappears from the learner programme list",
      !progListAfterHide.some((p) => p.id === programme.id),
    );

    const unhiddenProgramme = await unhideNode(adminId, "programme", programme.id);
    check("admin CAN unhide a Micro Programme", unhiddenProgramme.ok);
    check("the unhidden programme is visible again", (await getPublishedProgrammeBySlug(programme.slug)) !== null);

    // Hiding a programme must not hide its credentials (they are 'includes', not 'contains').
    await hideNode(adminId, "programme", programme.id);
    const credentialStillLive = await getPublishedCredentialBySlug(credential.slug);
    check(
      "hiding a programme does NOT hide its linked credentials (includes != contains)",
      credentialStillLive !== null,
    );
    await unhideNode(adminId, "programme", programme.id);

    const progDetail = await getAdminProgramme(adminId, programme.id);
    check("the admin programme detail lists its linked credentials", progDetail.ok && progDetail.value.credentials.length === 3);

    // -----------------------------------------------------------------------
    section("Ancestor-hidden content stays blocked:");

    await hideNode(adminId, "project", project.id);
    const ancestorHidden = await getPublishedCredentialBySlug(credential.slug);
    check(
      "hiding the PROJECT hides its published credential from learners (ancestor rule)",
      ancestorHidden === null,
    );
    const stillPublished = await query<{ publication_status: string; visibility: string }>(
      `SELECT publication_status, visibility FROM content_nodes WHERE id = $1`,
      [credential.id],
    );
    check(
      "the credential's own state was NOT modified by hiding its ancestor",
      stillPublished[0].publication_status === "published" && stillPublished[0].visibility === "visible",
    );
    await unhideNode(adminId, "project", project.id);
    check(
      "unhiding the project restores the credential to learners",
      (await getPublishedCredentialBySlug(credential.slug)) !== null,
    );

    // -----------------------------------------------------------------------
    section("Audit events (test 60):");

    const events = await query<{ action: string; entity_type: string; entity_id: string; actor_id: string; diff: unknown }>(
      `SELECT action, entity_type, entity_id, actor_id, diff
         FROM audit_events
        WHERE actor_id = $1
        ORDER BY created_at`,
      [adminId],
    );
    const actions = new Set(events.map((e) => e.action));

    for (const expected of [
      "project_created",
      "project_updated",
      "project_published",
      "project_hidden",
      "project_unhidden",
      "credential_created",
      "credential_updated",
      "credential_published",
      "credential_hidden",
      "credential_unhidden",
      "programme_created",
      "programme_published",
      "programme_hidden",
      "programme_unhidden",
      "programme_credentials_linked",
      "banner_uploaded",
    ]) {
      check(`audit event recorded: ${expected}`, actions.has(expected));
    }

    check("every audit event names the acting admin", events.every((e) => e.actor_id === adminId));
    check(
      "every audit event names its entity",
      events.every((e) => ["project", "credential", "programme"].includes(e.entity_type) && e.entity_id),
    );

    const serialized = JSON.stringify(events);
    check(
      "audit metadata contains no learner email",
      !serialized.includes(`it-learner-${tag}@boostmyskills.test`),
    );
    check("audit metadata contains no password/secret key", !/password|secret|token|api[_-]?key/i.test(serialized));
    check("audit metadata contains no raw file bytes", !serialized.includes("\\u0089PNG") && !serialized.includes("data:image"));
    check(
      "the banner audit event records the file id but not the filename",
      (() => {
        const banner = events.find((e) => e.action === "banner_uploaded");
        const diff = (banner?.diff ?? {}) as Record<string, unknown>;
        return diff.file_id === uploaded.value.fileId && !JSON.stringify(diff).includes("passwd");
      })(),
    );

    // Failed mutations must not be audited.
    const learnerEvents = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_events WHERE actor_id = $1`,
      [fx.learnerId],
    );
    check("a refused (learner) mutation wrote NO audit event", learnerEvents[0].n === 0);

    // -----------------------------------------------------------------------
    // -----------------------------------------------------------------------
    section("State separation — publish/hide/unhide do not bleed into each other:");

    // Unhiding a DRAFT must not publish it.
    const draftNodeResult = await createCredential(adminId, {
      title: `Draft State ${tag}`,
      code: "MC-ST",
      organisation: "Res4City",
      author: "A",
      projectId: project.id,
      summary: "State separation probe.",
    });
    if (!draftNodeResult.ok) throw new Error("setup failed");
    const draftNode = draftNodeResult.value;
    createdNodeIds.push(draftNode.id);

    const unhidDraft = await unhideNode(adminId, "credential", draftNode.id);
    check("unhiding a DRAFT does not publish it", unhidDraft.ok && unhidDraft.value.publication_status === "draft");
    check(
      "an unhidden DRAFT is still invisible to learners",
      (await getPublishedCredentialBySlug(draftNode.slug)) === null,
    );

    // Publishing a node an admin explicitly HID must not silently unhide it.
    await publishNode(adminId, "credential", draftNode.id); // first publication -> visible
    const firstPub = await query<{ visibility: string }>(
      `SELECT visibility FROM content_nodes WHERE id = $1`,
      [draftNode.id],
    );
    check("first publication makes the node visible", firstPub[0].visibility === "visible");

    await hideNode(adminId, "credential", draftNode.id); // deliberate hide
    const rePublished = await publishNode(adminId, "credential", draftNode.id);
    check(
      "re-publishing a deliberately HIDDEN node does NOT silently unhide it",
      rePublished.ok && rePublished.value.visibility === "hidden",
    );
    check(
      "the re-published-but-hidden node stays invisible to learners",
      (await getPublishedCredentialBySlug(draftNode.slug)) === null,
    );
    const explicitUnhide = await unhideNode(adminId, "credential", draftNode.id);
    check("an explicit unhide restores it", explicitUnhide.ok && explicitUnhide.value.visibility === "visible");

    // Hiding only touches visibility; publishing only touches publication state.
    const hideOnly = await hideNode(adminId, "credential", draftNode.id);
    check(
      "hide changes visibility only (publication_status preserved)",
      hideOnly.ok && hideOnly.value.publication_status === "published" && hideOnly.value.visibility === "hidden",
    );
    await unhideNode(adminId, "credential", draftNode.id);

    // -----------------------------------------------------------------------
    section("A hidden credential is inaccessible through the learner PLAYER path:");

    const { getCredentialPlayer } = await import("@/lib/player/playerData");
    await query(
      `INSERT INTO enrollments (user_id, node_id, status) VALUES ($1, $2, 'active')
       ON CONFLICT (user_id, node_id) DO NOTHING`,
      [fx.learnerId, fx.credentialId],
    );
    // getCredentialPlayer returns CredentialPlayer | null — null means "not
    // accessible" (draft / hidden / ancestor-hidden / not enrolled).
    const playerBefore = await getCredentialPlayer(fx.learnerId, fx.credentialSlug);
    check("an enrolled learner can open the player while visible", playerBefore !== null);

    await hideNode(adminId, "credential", fx.credentialId);
    const playerAfterHide = await getCredentialPlayer(fx.learnerId, fx.credentialSlug);
    check(
      "an ENROLLED learner cannot open the player once the credential is hidden",
      playerAfterHide === null,
    );

    await unhideNode(adminId, "credential", fx.credentialId);
    const playerAfterUnhide = await getCredentialPlayer(fx.learnerId, fx.credentialSlug);
    check("the player is accessible again after unhide", playerAfterUnhide !== null);

    // -----------------------------------------------------------------------
    section("Programme links — stale removal and contiguous positions:");

    await setProgrammeCredentials(adminId, programme.id, [
      credential.id,
      fx.credentialId,
      draftNode.id,
    ]);
    const three = await query<{ child_id: string; position: number }>(
      `SELECT child_id, position FROM content_links
        WHERE parent_id = $1 AND relation = 'includes' ORDER BY position`,
      [programme.id],
    );
    check("three links stored", three.length === 3);
    check("positions are contiguous 0,1,2", three.map((r) => r.position).join(",") === "0,1,2");

    // Remove the middle one — positions must close up, not leave a gap.
    await setProgrammeCredentials(adminId, programme.id, [credential.id, draftNode.id]);
    const two = await query<{ child_id: string; position: number }>(
      `SELECT child_id, position FROM content_links
        WHERE parent_id = $1 AND relation = 'includes' ORDER BY position`,
      [programme.id],
    );
    check("the removed link is GONE (stale links are deleted, not kept)", two.length === 2);
    check(
      "the removed credential is no longer linked",
      !two.some((r) => r.child_id === fx.credentialId),
    );
    check("positions remain contiguous 0,1 after removal", two.map((r) => r.position).join(",") === "0,1");

    // An empty list clears the membership entirely.
    const cleared = await setProgrammeCredentials(adminId, programme.id, []);
    check("an empty list clears all links", cleared.ok);
    const none = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM content_links WHERE parent_id = $1 AND relation = 'includes'`,
      [programme.id],
    );
    check("no links remain after clearing", none[0].n === 0);

    // A failed link replacement must leave the PREVIOUS membership intact.
    await setProgrammeCredentials(adminId, programme.id, [credential.id, fx.credentialId]);
    const badReplace = await setProgrammeCredentials(adminId, programme.id, [
      credential.id,
      project.id, // invalid: a project
    ]);
    check("a replacement containing an invalid child is refused", !badReplace.ok);
    const survived = await query<{ child_id: string; position: number }>(
      `SELECT child_id, position FROM content_links
        WHERE parent_id = $1 AND relation = 'includes' ORDER BY position`,
      [programme.id],
    );
    check(
      "the REFUSED replacement left the previous membership completely intact (atomic)",
      survived.length === 2 && survived[0].child_id === credential.id,
    );

    // A soft-deleted credential cannot be linked.
    const softDeletedResult = await createCredential(adminId, {
      title: `Soft Deleted ${tag}`,
      code: "MC-SD",
      organisation: "Res4City",
      author: "A",
      projectId: project.id,
      summary: "Will be soft-deleted.",
    });
    if (softDeletedResult.ok) {
      createdNodeIds.push(softDeletedResult.value.id);
      await query(`UPDATE content_nodes SET deleted_at = now() WHERE id = $1`, [
        softDeletedResult.value.id,
      ]);
      const deletedLink = await setProgrammeCredentials(adminId, programme.id, [
        softDeletedResult.value.id,
      ]);
      check("a SOFT-DELETED credential cannot be linked", !deletedLink.ok && deletedLink.code === "invalid_link");
    }

    // -----------------------------------------------------------------------
    section("Banner: metadata preservation and key derivation:");

    const beforeMeta = await query<{ metadata: { author?: string; bannerFileId?: string } }>(
      `SELECT metadata FROM content_nodes WHERE id = $1`,
      [credential.id],
    );
    check("the credential still has its author in metadata", beforeMeta[0].metadata.author === "Dr Author");

    const secondBanner = await uploadBanner(adminId, {
      nodeType: "credential",
      nodeId: credential.id,
      // A hostile name with a misleading extension: the key must not inherit it.
      filename: "payload.php.jpg",
      contentType: "image/png",
      bytes: PNG_BYTES,
    });
    check("a second banner upload succeeds", secondBanner.ok);
    if (secondBanner.ok) {
      createdFileIds.push(secondBanner.value.fileId);

      const afterMeta = await query<{ metadata: { author?: string; bannerFileId?: string } }>(
        `SELECT metadata FROM content_nodes WHERE id = $1`,
        [credential.id],
      );
      check(
        "adding a banner PRESERVED the existing metadata.author (merge, not replace)",
        afterMeta[0].metadata.author === "Dr Author",
      );
      check(
        "metadata.bannerFileId now points at the new file",
        afterMeta[0].metadata.bannerFileId === secondBanner.value.fileId,
      );

      const key = await query<{ storage_key: string }>(`SELECT storage_key FROM files WHERE id = $1`, [
        secondBanner.value.fileId,
      ]);
      check(
        "the storage key extension comes from the DETECTED type (.png), not the filename",
        key[0].storage_key.endsWith(".png"),
      );
      check(
        "the raw filename did not leak into the key",
        !key[0].storage_key.includes("payload") && !key[0].storage_key.includes("php"),
      );
    }

    // -----------------------------------------------------------------------
    section("Audit atomicity — a failed audit rolls the mutation back:");

    // Force the audit INSERT to fail (entity_id is cast to uuid) inside a
    // transaction that has already mutated a content node. The mutation must not
    // survive. This exercises the REAL recordAuditEvent + the real tx helper.
    const titleBefore = await query<{ title: string }>(
      `SELECT title FROM content_nodes WHERE id = $1`,
      [credential.id],
    );

    let rolledBack = false;
    try {
      await withTransaction(async (tx) => {
        await tx.query(`UPDATE content_nodes SET title = $2 WHERE id = $1`, [
          credential.id,
          "SHOULD NOT PERSIST",
        ]);
        // entity_id is not a uuid -> the audit insert throws -> tx rolls back.
        await recordAuditEvent(
          adminId,
          "credential_updated",
          "credential",
          "not-a-uuid",
          {},
          tx,
        );
      });
    } catch {
      rolledBack = true;
    }
    check("a failing audit insert aborts the transaction", rolledBack);

    const titleAfter = await query<{ title: string }>(
      `SELECT title FROM content_nodes WHERE id = $1`,
      [credential.id],
    );
    check(
      "the content mutation was ROLLED BACK with the failed audit (no orphan change)",
      titleAfter[0].title === titleBefore[0].title && titleAfter[0].title !== "SHOULD NOT PERSIST",
    );

    const orphanAudit = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM audit_events WHERE entity_id IS NULL AND actor_id = $1`,
      [adminId],
    );
    check("no malformed audit row was written", orphanAudit[0].n === 0);

    // -----------------------------------------------------------------------
    section("Day 5 certificate issuance is unaffected by the admin-created credential:");

    // An ineligible/unknown learner must never receive a certificate for a
    // freshly published credential, whether the service throws or returns a
    // failure result. Either way, no row may appear.
    const ghostUserId = randomUUID();
    let issued = false;
    try {
      const result = await issueCertificateIfEligible(ghostUserId, credential.id);
      issued = result.ok === true;
    } catch {
      issued = false; // a thrown domain/DB error is an acceptable refusal
    }
    check("issuing a certificate for an unknown learner does not succeed", !issued);

    const ghostCerts = await query<{ n: number }>(
      `SELECT count(*)::int AS n FROM certificates WHERE user_id = $1`,
      [ghostUserId],
    );
    check("no certificate row was created for the unknown learner", ghostCerts[0].n === 0);
  } finally {
    // Remove Day 6 rows first (the fixture cleanup only knows its own ids).
    await query(`DELETE FROM audit_events WHERE actor_id = ANY($1::uuid[])`, [
      [adminId, inactiveAdminId, fx.learnerId, fx.otherLearnerId],
    ]);
    await query(`DELETE FROM certificates WHERE node_id = ANY($1::uuid[])`, [createdNodeIds]);
    await query(`DELETE FROM enrollments WHERE node_id = ANY($1::uuid[])`, [createdNodeIds]);
    await query(`DELETE FROM progress_records WHERE node_id = ANY($1::uuid[])`, [createdNodeIds]);
    await query(`DELETE FROM files WHERE id = ANY($1::uuid[])`, [createdFileIds]);
    await query(
      `DELETE FROM content_links WHERE parent_id = ANY($1::uuid[]) OR child_id = ANY($1::uuid[])`,
      [createdNodeIds],
    );
    await query(`DELETE FROM content_nodes WHERE id = ANY($1::uuid[])`, [createdNodeIds]);
    await query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[adminId, inactiveAdminId]]);
    await fx.cleanup();
    await closePool();
  }

  summarize("admin content");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
