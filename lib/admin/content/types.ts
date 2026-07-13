// Day 6 admin content CRUD — shared types.
//
// Types only (no runtime values), so this module is erasable and safe to import
// from the pure validator layer that the node-based test runner loads directly.

import type { NodeType } from "@/lib/db/content";

export type AdminNodeType = Extract<NodeType, "project" | "credential" | "programme">;

export type PublicationStatus = "draft" | "published" | "archived";
export type Visibility = "visible" | "hidden";

export type AdminErrorCode =
  | "forbidden" // actor is not an active admin (re-checked against users.role)
  | "invalid_input" // one or more fields failed validation (see fieldErrors)
  | "not_found"
  | "slug_taken"
  | "invalid_link" // illegal / self / cyclic content_links edge
  | "not_publishable" // publish-readiness failed (see fieldErrors)
  | "banner_rejected"
  | "storage_failed"
  | "conflict";

export interface AdminFieldErrors {
  [field: string]: string;
}

/**
 * Result of every admin service call. Errors are returned, not thrown, so an
 * action can map them to safe feedback without leaking internals (the same
 * discriminated-union style the Day 3/5 services use).
 */
export type AdminResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: AdminErrorCode; fieldErrors?: AdminFieldErrors };

/** The verified acting admin. `id` always comes from users.role in the database. */
export interface AdminActor {
  id: string;
  email: string;
}

/** A content_nodes row as the admin console sees it (unlike the learner UI, admin sees state). */
export interface AdminNode {
  id: string;
  node_type: AdminNodeType;
  slug: string;
  title: string;
  code: string | null;
  organisation: string | null;
  summary: string | null;
  banner_url: string | null;
  publication_status: PublicationStatus;
  visibility: Visibility;
  metadata: AdminNodeMetadata;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Day 6 uses content_nodes.metadata for the fields that have no dedicated column,
 * which is why Day 6 needs no migration. `bannerFileId` links to the files row;
 * the rendered URL is mirrored into the existing banner_url column so the learner
 * cards (which already read banner_url) work with no component changes.
 */
export interface AdminNodeMetadata {
  author?: string;
  bannerFileId?: string;
  [key: string]: unknown;
}

export interface ProjectInput {
  title: string;
  slug?: string;
  organisation?: string;
  summary?: string;
}

export interface CredentialInput {
  title: string;
  code: string;
  organisation: string;
  author: string;
  projectId: string;
  summary: string;
  slug?: string;
}

export interface ProgrammeInput {
  title: string;
  code?: string;
  organisation: string;
  summary: string;
  slug?: string;
  credentialIds?: string[];
}

export interface AdminProjectSummary extends AdminNode {
  credentialCount: number;
}

export interface AdminProgrammeDetail extends AdminNode {
  /** Linked credentials in content_links.position order. */
  credentials: Array<Pick<AdminNode, "id" | "title" | "code" | "publication_status" | "visibility">>;
}

export interface AdminCredentialDetail extends AdminNode {
  projectId: string | null;
  projectTitle: string | null;
}

/** Result of a publish-readiness check (Step 4 / Step 10). */
export interface PublishReadiness {
  ok: boolean;
  errors: AdminFieldErrors;
}
