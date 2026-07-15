// Day 7 builder-route context enforcement (Codex D7-CX-001, D7-RX-001, D7-RR2-001).
//
// The exact-path invariant now lives in ONE canonical authority,
// `lib/content/hierarchyIntegrity.ts`, shared by builder mutations, publish readiness, learner
// unit authorization and certificate scoping — so writes and reads can never disagree on what
// "belongs to this Credential" means. This module simply re-exports the two helpers the builder
// mutation services use, preserving their import path and names.
//
// THE THREAT (unchanged): the builder route is /admin/credentials/<credentialId>/builder, and
// every mutating form carries that credentialId as a hidden field plus a target node/parent id.
// Both are attacker-controlled, so before any write the service proves — from
// content_nodes/content_links — that the target (or a create's parent) sits on the EXACT
// authored path Credential -> Section -> Subsection -> Unit under the route Credential. Any
// foreign, orphaned, multiply-parented, wrong-kind, shortcut or cyclic graph is `not_found`.

export {
  assertExactNodePathInCredential,
  assertCreateParentInCredential,
} from "@/lib/content/hierarchyIntegrity";
