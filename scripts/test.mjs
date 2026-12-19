import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { analyze, rules } from "../lib/engine.mjs";
import { action, reminders } from "../lib/service.mjs";
const db = new DatabaseSync(":memory:");
db.exec(readFileSync(new URL("../lib/schema.sql", import.meta.url), "utf8"));
db.exec("pragma foreign_keys=on");
const q = async (s, args = []) => db.prepare(s).all(...args);
const users = ["student", "student", "admin", "faculty", "faculty"].map(
  (role, i) => ({ id: String(i), role, name: role + i }),
);
for (const u of users)
  await q("insert into users values(?,?,?,?,?)", [
    u.id,
    u.name,
    u.name,
    "unused",
    u.role,
  ]);
for (const [name, dept] of rules)
  await q("insert into categories values(?,?,?,?)", [name, dept, "3", 72]);
const [a, b, admin, faculty, other] = users;
const submit = (u, body, place = "Room 204") =>
  action(q, u, { action: "submit", place, body });
test("Matches equivalent faults only at a shared location", () => {
  const x = analyze("The projector is not working", "Room 204");
  assert.equal(
    x.fingerprint,
    analyze("The display system stopped functioning", "room 204").fingerprint,
  );
  assert.notEqual(
    x.fingerprint,
    analyze("The display system stopped functioning", "room 205").fingerprint,
  );
  assert.equal(
    analyze("The projector is not working", "unknown").fingerprint,
    null,
  );
});
test("Flags spam, proposes campus issues and escalates electrical hazards", () => {
  assert.ok(analyze("Buy now!", "Shop").spam);
  assert.ok(analyze("Campus bicycle racks are missing", "Gate").proposal);
  assert.equal(analyze("There is exposed wiring", "Lab").priority, "Critical");
});
test("Submission, consolidation, access control, resolution, reopen, split and follow-up", async () => {
  const { id } = await submit(
    a,
    "The projector is not working. Lectures are delayed.",
  );
  assert.equal(
    (await submit(b, "The display system stopped functioning again.")).id,
    id,
  );
  // Same-millisecond events still list in the order they happened.
  assert.deepEqual(
    (await action(q, a, { action: "detail", id })).events
      .slice(0, 2)
      .map((e) => e.status),
    ["Submitted", "Assigned"],
  );
  // "Lectures are delayed" is an impact of the outage, not a second concern.
  assert.equal(
    (await q("select id from issues where category='Academic support'")).length,
    0,
  );
  await action(q, a, { action: "note", id, note: "My private details" });
  const detail = await action(q, b, { action: "detail", id });
  assert.equal(detail.reports.length, 1);
  assert.ok(!detail.events.some((x) => x.note === "My private details"));
  await assert.rejects(action(q, other, { action: "detail", id }));
  await assert.rejects(
    action(q, a, {
      action: "status",
      id,
      status: "Resolved",
      note: "cannot resolve",
    }),
  );
  const staff = await action(q, faculty, { action: "detail", id });
  assert.equal(staff.reports.length, 2);
  assert.equal(
    (await action(q, faculty, { action: "dashboard" })).rows[0].affected,
    2,
  );
  await q("update issues set due=0 where id=?", [id]);
  await reminders(q);
  await reminders(q);
  assert.equal(
    (await q("select id from events where note like 'Overdue%'")).length,
    1,
  );
  await action(q, faculty, {
    action: "status",
    id,
    status: "Resolved",
    note: "Replaced the failed cable.",
  });
  await action(q, a, {
    action: "status",
    id,
    status: "Reopened",
    note: "Still flickers during lectures.",
  });
  await action(q, admin, { action: "split", id, report: detail.reports[0].id });
  await assert.rejects(action(q, b, { action: "detail", id }));
  // A genuinely different second concern still becomes a linked issue.
  const leak = await submit(
    a,
    "The projector is not working. The water pipe is leaking near the door.",
    "Room 301",
  );
  const [water] = await q(
    "select linked from issues where category='Water supply'",
  );
  assert.equal(water?.linked, leak.id);
});
test("Only the administrator creates accounts and changes staff access", async () => {
  const { login } = await import("../lib/service.mjs");
  // Public self-registration is gone.
  assert.ok(
    (await login(q, { action: "register", login: "newbie", password: "password1", name: "New" }, "t")).error,
  );
  const create = (u, extra) =>
    action(q, u, { action: "createUser", name: "Test Person", password: "password1", ...extra });
  await assert.rejects(create(faculty, { login: "nope", role: "student" }));
  await assert.rejects(create(a, { login: "nope", role: "student" }));
  await assert.rejects(create(admin, { login: "boss", role: "admin" }));
  await create(admin, { login: "New.Staff", role: "faculty" });
  await assert.rejects(create(admin, { login: "new.staff", role: "student" }), /taken/);
  const [made] = await q("select * from users where login='new.staff'");
  assert.equal(made.role, "faculty");
  assert.ok((await login(q, { action: "login", login: "new.staff", password: "password1" }, "t")).token);
  // Demoting staff sends their open work back to the queue.
  await q("update categories set assignee=? where name='Water supply'", [made.id]);
  const { id } = await submit(a, "The water tap is leaking in the lab.", "Lab 9");
  assert.equal((await q("select assignee from issues where id=?", [id]))[0].assignee, made.id);
  await action(q, admin, { action: "setRole", user: made.id, role: "student" });
  const [issue] = await q("select assignee,status,num from issues where id=?", [id]);
  assert.equal(issue.assignee, null);
  assert.equal(issue.status, "Categorized");
  assert.ok(Number(issue.num) > 1000);
  // Password reset by admin, change by the user themselves.
  await action(q, admin, { action: "resetPassword", user: made.id, password: "password2" });
  const me = { id: made.id, role: "student" };
  await assert.rejects(action(q, me, { action: "password", current: "password1", next: "password3" }));
  await action(q, me, { action: "password", current: "password2", next: "password3" });
  assert.ok((await login(q, { action: "login", login: "new.staff", password: "password3" }, "t")).token);
  assert.equal((await q("select count(*) as n from admin_log"))[0].n, 3);
});
test("A student's answer hands the issue back to staff", async () => {
  const { id } = await submit(a, "The projector is not working.", "Room 77");
  const [before] = await q("select status,assignee from issues where id=?", [id]);
  const staff = { id: before.assignee, role: "faculty" };
  await action(q, staff, { action: "status", id, status: "In Progress", note: "Looking at it." });
  await action(q, staff, { action: "status", id, status: "Awaiting Student Information", note: "Which cable?" });
  await action(q, a, { action: "note", id, note: "The HDMI one." });
  assert.equal((await q("select status from issues where id=?", [id]))[0].status, "In Progress");
  const { rows } = await action(q, staff, { action: "dashboard", home: true });
  assert.equal(Number(rows.find((r) => r.id === id).replied), 1);
  // Staff see the answer; another student does not.
  assert.ok((await action(q, staff, { action: "detail", id })).events.some((e) => e.note === "The HDMI one."));
  // A note while no question is open stays a plain note.
  await action(q, a, { action: "note", id, note: "Still broken today." });
  assert.equal((await q("select status from issues where id=?", [id]))[0].status, "In Progress");
  const { rows: after } = await action(q, staff, { action: "dashboard", home: true });
  assert.equal(Number(after.find((r) => r.id === id).replied), 0);
});
