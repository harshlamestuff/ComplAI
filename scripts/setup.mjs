import { transaction, migrate, uid, password, close } from "../lib/db.mjs";
import { rules } from "../lib/engine.mjs";
import { action } from "../lib/service.mjs";
const local = !process.env.DATABASE_URL && !process.env.VERCEL;
await transaction(async (q) => {
  await migrate(q);
  if (!local) {
    for (const table of [
      "users",
      "sessions",
      "attempts",
      "categories",
      "issues",
      "reports",
      "events",
      "admin_log",
    ]) {
      await q("alter table " + table + " enable row level security");
      await q(
        "revoke all privileges on table " +
          table +
          " from public, anon, authenticated",
      );
    }
  }
  async function account(login, name, role, secret) {
    const [existing] = await q("select id from users where login=?", [login]);
    if (existing) return existing.id;
    const id = uid();
    await q("insert into users values(?,?,?,?,?)", [
      id,
      name,
      login,
      password(secret),
      role,
    ]);
    return id;
  }
  if (
    !local &&
    (!process.env.ADMIN_LOGIN || !(process.env.ADMIN_PASSWORD?.length >= 12))
  )
    throw Error("Set ADMIN_LOGIN and a 12+ character ADMIN_PASSWORD");
  await account(
    local ? "admin" : process.env.ADMIN_LOGIN.trim().toLowerCase(),
    "Campus Admin",
    "admin",
    local ? "admin123" : process.env.ADMIN_PASSWORD,
  );
  if (local) {
    // Easy local demo logins: sign-in name + "123" (passwords need 8+ chars).
    const staff = await account("staff", "Ravi Kumar", "faculty", "staff123");
    const itstaff = await account(
      "itstaff",
      "Meera Shah",
      "faculty",
      "itstaff123",
    );
    const student = await account("student", "Asha Rao", "student", "student123");
    const student2 = await account(
      "student2",
      "Dev Patel",
      "student",
      "student123",
    );
    for (const [name, dept] of rules)
      await q(
        "insert into categories values(?,?,?,?) on conflict(name) do nothing",
        [
          name,
          dept,
          dept === "Facilities" ? staff : dept === "IT Services" ? itstaff : null,
          72,
        ],
      );
    if (!(await q("select id from reports limit 1")).length) {
      const as = (id, role) => ({ id, role });
      const submit = (who, body, place) =>
        action(q, as(who, "student"), { action: "submit", body, place });
      // Shared projector fault: two students, grouped into one issue.
      await submit(student, "The projector is not working and lectures are delayed.", "Room 204");
      await submit(student2, "The display system stopped functioning.", "Room 204");
      // IT staff asks a question, so Asha sees "Question for you".
      const wifi = (
        await submit(student, "Wi-Fi keeps disconnecting during study sessions.", "Main library")
      ).id;
      await action(q, as(itstaff, "faculty"), {
        action: "status",
        id: wifi,
        status: "Awaiting Student Information",
        note: "Which floor of the library are you on?",
      });
      // Fixed issue, so Dev can try "Still broken? Reopen".
      const tap = (
        await submit(student2, "The tap is dripping near the entrance.", "Hostel B")
      ).id;
      await action(q, as(staff, "faculty"), {
        action: "status",
        id: tap,
        status: "Resolved",
        note: "Replaced the worn washer.",
      });
      // Something already being worked on.
      const cooler = (
        await submit(student2, "The water cooler is leaking on the second floor.", "Science block")
      ).id;
      await action(q, as(staff, "faculty"), {
        action: "status",
        id: cooler,
        status: "In Progress",
        note: "Plumber booked for this afternoon.",
      });
      // Two items for the admin inbox: an unknown category and spam.
      await submit(student, "Campus bicycle racks are missing near the main gate.", "Main gate");
      await submit(student2, "Buy now and claim a promo code for cheap phones.", "Notice board");
    }
  } else
    for (const [name, dept] of rules)
      await q(
        "insert into categories values(?,?,?,?) on conflict(name) do nothing",
        [name, dept, null, 72],
      );
});
await close();
console.log(
  local
    ? "Local demo ready. Sign in as admin, staff, itstaff, student or student2 — password is the name + 123 (e.g. admin123)."
    : "Hosted database ready.",
);
