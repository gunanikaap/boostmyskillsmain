// Day 7 — pure maintenance-state checks. No database.
//
// parseMaintenanceState is the whole trust surface for a stored settings row: it decides
// whether the platform is locked. It must never throw, and it must FAIL SAFE — a corrupt
// row means "open", never "everyone locked out".

import {
  DEFAULT_MAINTENANCE_MESSAGE,
  parseMaintenanceState,
  validateMaintenanceMessage,
} from "@/lib/settings/maintenanceState";

let failures = 0;
let total = 0;
function check(name: string, cond: boolean): void {
  total++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}`);
  if (!cond) failures++;
}
function section(title: string): void {
  console.log(title);
}

section("Parsing the stored settings row:");
check("enabled: true is ON", parseMaintenanceState({ enabled: true }).enabled === true);
check("enabled: false is OFF", parseMaintenanceState({ enabled: false }).enabled === false);
check(
  "the Day 1 seed shape {\"enabled\": false} parses as OFF",
  parseMaintenanceState({ enabled: false }).enabled === false,
);
check(
  "a full Day 7 row parses",
  parseMaintenanceState({
    enabled: true,
    message: "Back at 09:00.",
    updatedAt: "2026-07-14T10:00:00.000Z",
    updatedBy: "abc",
  }).message === "Back at 09:00.",
);

section("");
section("FAIL SAFE — anything that is not exactly `true` leaves the site OPEN:");
check("missing key is OFF", parseMaintenanceState({}).enabled === false);
check("null is OFF", parseMaintenanceState(null).enabled === false);
check("undefined is OFF", parseMaintenanceState(undefined).enabled === false);
check('the STRING "true" is OFF (not a boolean)', parseMaintenanceState({ enabled: "true" }).enabled === false);
check("the number 1 is OFF", parseMaintenanceState({ enabled: 1 }).enabled === false);
check("an array is OFF", parseMaintenanceState([1, 2, 3]).enabled === false);
check("a bare string is OFF", parseMaintenanceState("enabled").enabled === false);
check("a number is OFF", parseMaintenanceState(42).enabled === false);
check("junk does not throw", (() => { try { parseMaintenanceState({ enabled: {} }); return true; } catch { return false; } })());

section("");
section("Message handling:");
check(
  "an absent message falls back to the required copy",
  parseMaintenanceState({ enabled: true }).message === DEFAULT_MAINTENANCE_MESSAGE,
);
check(
  "the default copy is exactly the wording the brief specifies",
  DEFAULT_MAINTENANCE_MESSAGE === "BoostMySkills is temporarily undergoing maintenance.",
);
check(
  "an empty message falls back to the default",
  parseMaintenanceState({ enabled: true, message: "   " }).message === DEFAULT_MAINTENANCE_MESSAGE,
);
check(
  "a non-string message falls back to the default",
  parseMaintenanceState({ enabled: true, message: 12345 }).message === DEFAULT_MAINTENANCE_MESSAGE,
);
check(
  "an over-long stored message is truncated, not rejected at read time",
  parseMaintenanceState({ enabled: true, message: "x".repeat(900) }).message.length === 500,
);
check("a 500-char message is accepted on write", validateMaintenanceMessage("x".repeat(500)).ok);
check("a 501-char message is REJECTED on write", !validateMaintenanceMessage("x".repeat(501)).ok);
check("an empty message is accepted on write (means: use the default)", validateMaintenanceMessage("").ok);

section("");
section("updatedBy is a safe identifier, never an email:");
check(
  "updatedBy round-trips a user id",
  parseMaintenanceState({ enabled: true, updatedBy: "u-123" }).updatedBy === "u-123",
);
check(
  "a non-string updatedBy becomes null",
  parseMaintenanceState({ enabled: true, updatedBy: { email: "a@b.c" } }).updatedBy === null,
);
check("absent updatedAt becomes null", parseMaintenanceState({ enabled: true }).updatedAt === null);

console.log("");
if (failures > 0) {
  console.error(`${failures}/${total} maintenance check(s) FAILED.`);
  process.exit(1);
}
console.log(`All ${total} maintenance checks PASSED.`);
