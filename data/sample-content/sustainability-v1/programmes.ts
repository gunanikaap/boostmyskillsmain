import type { ProgrammeDef } from "./types";
import { programmeId } from "./ids";

/**
 * The four Micro Programmes.
 *
 * `credentialCodes` is the SOURCE OF TRUTH for programme ordering. The seed writes
 * each as an `includes` link with `position = index + 1`, and the learner programme
 * page orders by `content_links.position` (lib/db/content.ts:getProgrammeCredentials),
 * so this array is exactly what a learner sees, top to bottom.
 *
 * Credentials are referenced by CODE rather than uuid so the ordering stays readable
 * and a typo becomes a test failure (tests/sample-content.check.mts asserts every code
 * resolves to a known sample credential) rather than a silently missing link.
 *
 * Linking a credential here does NOT change its publication state — `includes` is
 * membership only and never affects the credential's own visibility (001_core_schema.sql).
 */
export const PROGRAMMES: ProgrammeDef[] = [
  {
    id: programmeId(1),
    code: "BMS-GWE-201",
    slug: "sample-green-workplace-essentials",
    title: "Green Workplace Essentials",
    subtitle: "by BoostMySkills",
    position: 1,
    purpose:
      "Help workplace teams understand core sustainability concepts, recognise climate and resource impacts, and implement practical improvements in everyday operations. The programme moves from the underlying ideas to the two areas where most workplaces have the clearest leverage: the energy they use and the resources they consume.",
    outcomes: [
      "Identify the important sustainability impacts of a workplace.",
      "Prioritise practical energy and resource actions.",
      "Use simple evidence to monitor whether an improvement worked.",
      "Build an achievable workplace action plan.",
    ],
    credentialCodes: ["BMS-SUS-101", "BMS-CLI-101", "BMS-ENE-101", "BMS-RWR-101"],
  },
  {
    id: programmeId(2),
    code: "BMS-CBO-201",
    slug: "sample-circular-business-operations",
    title: "Circular Business Operations",
    subtitle: "by BoostMySkills",
    position: 2,
    purpose:
      "Help operational and purchasing teams reduce resource waste, extend product life, and make more responsible supply and procurement decisions. The programme starts from sustainability fundamentals, then works through circular principles, supplier decisions, and the day-to-day management of materials, water and waste.",
    outcomes: [
      "Apply circular principles to business operations.",
      "Identify product-life-extension opportunities.",
      "Include sustainability in supplier and purchasing decisions.",
      "Improve material, water and waste management.",
    ],
    credentialCodes: ["BMS-SUS-101", "BMS-CIR-101", "BMS-SCM-101", "BMS-RWR-101"],
  },
  {
    id: programmeId(3),
    code: "BMS-EST-201",
    slug: "sample-esg-sustainable-transformation",
    title: "ESG and Sustainable Transformation",
    subtitle: "by BoostMySkills",
    position: 3,
    purpose:
      "Help teams combine credible sustainability information, project delivery, and employee engagement into a practical transformation approach. The programme connects what is measured with how change is actually delivered and communicated, so that progress is both real and believable.",
    outcomes: [
      "Connect climate impacts with organisational priorities.",
      "Build credible ESG metrics and evidence.",
      "Embed sustainability in project governance.",
      "Communicate and support change without greenwashing.",
    ],
    credentialCodes: ["BMS-CLI-101", "BMS-ESG-101", "BMS-SPM-101", "BMS-BCG-101"],
  },
  {
    id: programmeId(4),
    code: "BMS-DSA-201",
    slug: "sample-digital-sustainability-in-practice",
    title: "Digital Sustainability in Practice",
    subtitle: "by BoostMySkills",
    position: 4,
    purpose:
      "Help digital and cross-functional teams reduce avoidable digital and operational impacts while managing practical organisational change. The programme pairs the physical realities behind digital services with the project and engagement skills needed to make an improvement stick.",
    outcomes: [
      "Recognise the physical impacts behind digital services.",
      "Improve device, data and energy practices.",
      "Manage sustainability improvements as structured projects.",
      "Engage colleagues in credible and lasting change.",
    ],
    // Five credentials — this programme is deliberately the longest.
    credentialCodes: [
      "BMS-SUS-101",
      "BMS-ENE-101",
      "BMS-GDT-101",
      "BMS-SPM-101",
      "BMS-BCG-101",
    ],
  },
];
