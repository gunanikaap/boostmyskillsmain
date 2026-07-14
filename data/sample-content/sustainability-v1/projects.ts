import type { ProjectDef } from "./types";
import { projectId } from "./ids";

/**
 * The two supporting Projects. They exist because `contains` ancestry drives
 * learner visibility (lib/content/visibility.ts): a credential is only visible
 * when it AND every `contains` ancestor is published + visible. So these must be
 * published + visible or the whole sample catalogue disappears from /courses.
 *
 * They are seed records for a demonstration catalogue. This does not change the
 * Admin rule that a Project created through the UI defaults to draft/hidden —
 * seed behaviour and Admin-creation defaults are separate concerns.
 */
export const PROJECTS: ProjectDef[] = [
  {
    id: projectId(1),
    slug: "sample-sustainable-workplace-skills",
    title: "Sustainable Workplace Skills",
    subtitle: "Everyday sustainability for working teams",
    description:
      "Practical sustainability capabilities for everyday workplace operations, resource use, digital work, and employee action.",
  },
  {
    id: projectId(2),
    slug: "sample-sustainable-business-transformation",
    title: "Sustainable Business Transformation",
    subtitle: "Circular, responsible and credible business change",
    description:
      "Practical sustainability capabilities for circular operations, responsible supply chains, ESG information, project delivery, and organisational change.",
  },
];
