// tests/hierarchy.check.mjs
// Pure content-hierarchy validation. Imports the REAL validators module as code
// (it has no value imports), so this exercises the exact rules the Day 3
// services and any future admin authoring rely on.
//
// Run with: node tests/hierarchy.check.mjs
import {
  validateHierarchyEdge,
  edgeWouldCycle,
  isNodeType,
  isUnitType,
} from "../lib/content/validators.ts";

let failures = 0;
function check(name, cond) {
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}

console.log("Valid 'contains' edges:");
check("project contains credential", validateHierarchyEdge("project", "credential", "contains").ok);
check("project contains programme", validateHierarchyEdge("project", "programme", "contains").ok);
check("credential contains section", validateHierarchyEdge("credential", "section", "contains").ok);
check("section contains subsection", validateHierarchyEdge("section", "subsection", "contains").ok);
check("subsection contains unit", validateHierarchyEdge("subsection", "unit", "contains").ok);

console.log("Valid 'includes' edges:");
check("programme includes credential", validateHierarchyEdge("programme", "credential", "includes").ok);

console.log("Invalid parent/child combinations are rejected:");
check(
  "credential CANNOT contain unit directly",
  validateHierarchyEdge("credential", "unit", "contains").error === "invalid_parent_child",
);
check(
  "unit CANNOT contain anything",
  validateHierarchyEdge("unit", "unit", "contains").error === "invalid_parent_child",
);
check(
  "section CANNOT contain credential",
  validateHierarchyEdge("section", "credential", "contains").error === "invalid_parent_child",
);
check(
  "programme CANNOT 'contain' a credential (must be 'includes')",
  validateHierarchyEdge("programme", "credential", "contains").error === "invalid_parent_child",
);
check(
  "project CANNOT 'include' a credential (must be 'contains')",
  validateHierarchyEdge("project", "credential", "includes").error === "invalid_parent_child",
);

console.log("Unsupported node kinds / relations / unit types are rejected:");
check(
  "unknown parent kind rejected",
  validateHierarchyEdge("lesson", "unit", "contains").error === "unknown_parent_type",
);
check(
  "unknown child kind rejected",
  validateHierarchyEdge("subsection", "quiz", "contains").error === "unknown_child_type",
);
check(
  "unknown relation rejected",
  validateHierarchyEdge("project", "credential", "links").error === "unknown_relation",
);
check("isNodeType('unit') true", isNodeType("unit"));
check("isNodeType('lesson') false", !isNodeType("lesson"));
check("isUnitType video/reading/mcq true", isUnitType("video") && isUnitType("reading") && isUnitType("mcq"));
check("isUnitType('essay') false", !isUnitType("essay"));

console.log("Cycle / self-reference protection:");
check("self edge is a cycle", edgeWouldCycle("A", "A", []));
check("child that is already an ancestor is a cycle", edgeWouldCycle("P", "C", ["X", "C"]));
check("normal edge is not a cycle", !edgeWouldCycle("P", "C", ["X", "Y"]));

console.log("");
if (failures > 0) {
  console.error(`${failures} hierarchy check(s) FAILED.`);
  process.exitCode = 1;
} else {
  console.log("All hierarchy checks PASSED.");
}
