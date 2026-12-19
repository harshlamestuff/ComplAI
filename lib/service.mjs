import { randomBytes } from "node:crypto";
import {
  uid,
  digest,
  password,
  matches,
  event,
  nextNumber,
} from "./db.mjs";
import { rules, faults } from "./engine.mjs";
import { intake } from "./intake.mjs";
const AWAITING = "Awaiting Student Information";
export class InputError extends Error {}
function requireThat(value, message) {
  if (!value) throw new InputError(message);
}
function str(data, key, min = 1, max = 200) {
  const s = data[key];
  requireThat(
    typeof s === "string" && s.trim().length >= min && s.trim().length <= max,
    "Check " + key + " (" + min + "–" + max + " characters).",
  );
  return s.trim();
}
export async function authenticate(q, key) {
  return (
    await q(
      "select u.id,u.name,u.login,u.role from sessions s join users u on u.id=s.uid where s.token=? and s.expires>?",
      [digest(key || ""), Date.now()],
    )
  )[0];
}
export async function login(q, d, ip) {
  // Only administrators create accounts (see the "createUser" action).
  if (d.action !== "login")
    return { error: "Accounts are created by a campus administrator." };
  const login = str(d, "login", 3, 80).toLowerCase(),
    pass = str(d, "password", 8, 200),
    now = Date.now();
  const id = digest(ip);
  await q("delete from attempts where expires<?", [now]);
  const [limit] = await q("select n from attempts where id=?", [id]);
  requireThat(
    !limit || limit.n < 40,
    "Too many attempts. Try again in 15 minutes.",
  );
  await q(
    "insert into attempts values(?,1,?) on conflict(id) do update set n=attempts.n+1",
    [id, now + 900000],
  );
  const [u] = await q("select * from users where login=?", [login]);
  if (!u || !matches(pass, u.password))
    return { error: "Sign-in name or password is incorrect." };
  const token = randomBytes(32).toString("hex");
  await q("delete from sessions where expires<?", [now]);
  await q("insert into sessions values(?,?,?)", [
    digest(token),
    u.id,
    now + 7 * 86400000,
  ]);
  return { token };
}
function scope(u) {
  return u.role === "admin"
    ? ["1=1", []]
    : u.role === "faculty"
      ? ["i.assignee=?", [u.id]]
      : [
          "exists(select 1 from reports r where r.issue=i.id and r.author=?)",
          [u.id],
        ];
}
async function issue(q, u, id) {
  const [where, args] = scope(u);
  const [i] = await q("select i.* from issues i where i.id=? and " + where, [
    id,
    ...args,
  ]);
  requireThat(i, "Issue unavailable.");
  return i;
}
export async function dashboard(q, u, d) {
  const [where, args] = scope(u),
    filters = [where],
    params = [...args];
  for (const key of ["status", "category", "priority", "department"])
    if (d[key]) {
      filters.push("i." + key + "=?");
      params.push(str(d, key));
    }
  if (d.since) {
    const time = Date.parse(d.since);
    requireThat(Number.isFinite(time), "Invalid date");
    filters.push("i.created>=?");
    params.push(time);
  }
  // Students only see public events and their own private notes.
  const student = u.role === "student",
    visible = student ? " and (e.private_to is null or e.private_to=?)" : "",
    seeArgs = student ? [u.id] : [];
  // Home screens get every accessible issue; the admin list pages by 12.
  const home = !!d.home,
    limit = home ? 300 : 12,
    offset = home ? 0 : Math.max(0, Math.min(100000, Number(d.page) || 0)) * 12;
  const now = Date.now(),
    base = " from issues i where " + filters.join(" and ");
  const rows = await q(
    "select i.*, (select count(distinct author) from reports where issue=i.id) as affected," +
      " (select max(e.created) from events e where e.issue=i.id" +
      visible +
      ") as activity," +
      " (select coalesce(au.role,'system') from events e left join users au on au.id=e.actor where e.issue=i.id" +
      visible +
      " order by e.created desc, e.id desc limit 1) as last_role," +
      // 1 when the newest thing on the issue is a student's answer to staff.
      " (select case when au.role='student' and e.previous='" + AWAITING + "' and e.status<>e.previous then 1 else 0 end" +
      " from events e left join users au on au.id=e.actor where e.issue=i.id" +
      visible +
      " order by e.created desc, e.id desc limit 1) as replied," +
      " (select hu.name from users hu where hu.id=i.assignee) as handler" +
      base +
      " order by i.updated desc,i.id limit ? offset ?",
    [...seeArgs, ...seeArgs, ...seeArgs, ...params, limit, offset],
  );
  const stats = await q(
    "select i.status,i.priority,i.category,i.department,i.assignee,count(*) as n,sum(case when i.due<? and i.status not in ('Rejected','Resolved') then 1 else 0 end) as overdue" +
      base +
      " group by i.status,i.priority,i.category,i.department,i.assignee",
    [now, ...params],
  );
  const admin = u.role === "admin";
  return {
    user: u,
    rows,
    stats,
    now,
    categories: await q("select * from categories order by name"),
    people: admin
      ? await q("select id,name,login,role from users order by name")
      : [],
    auditLog: admin
      ? await q(
          "select l.*,u.name from admin_log l join users u on u.id=l.actor order by l.created desc limit 30",
        )
      : [],
  };
}
export async function action(q, u, d) {
  if (d.action === "dashboard") return dashboard(q, u, d);
  if (d.action === "submit") {
    requireThat(u.role === "student", "Student access required");
    const body = str(d, "body", 12, 4000),
      place = str(d, "place", 2, 100);
    const id = await intake(q, u.id, body, place);
    for (const clause of body
      .split(/(?:[.;\n]|\band also\b|\balso\b)/i)
      .slice(1, 5)) {
      const primary = rules.find((r) =>
        new RegExp(r[2], "i").test(
          body.split(/[.;\n]|\band also\b|\balso\b/i)[0],
        ),
      );
      const secondary = rules.find((r) => new RegExp(r[2], "i").test(clause));
      // A clause that only reports the impact of the first problem
      // ("Lectures are delayed") is not a separate concern.
      const impactOnly =
        !faults.some((f) => new RegExp(f[1], "i").test(clause)) &&
        /delay|cancel|disrupt|interrupt|postpone/i.test(clause);
      if (
        primary &&
        secondary &&
        primary[0] !== secondary[0] &&
        !impactOnly &&
        clause.trim().length >= 12
      )
        await intake(q, u.id, clause.trim(), place, id);
    }
    return { id };
  }
  if (d.action === "password") {
    // Anyone may change their own password from the profile panel.
    const current = str(d, "current", 1, 200),
      next = str(d, "next", 8, 200);
    const [me] = await q("select password from users where id=?", [u.id]);
    requireThat(matches(current, me.password), "Current password is wrong.");
    await q("update users set password=? where id=?", [password(next), u.id]);
    return {};
  }
  if (["createUser", "setRole", "resetPassword"].includes(d.action)) {
    requireThat(u.role === "admin", "Administrator access required");
    if (d.action === "createUser") {
      const name = str(d, "name", 2, 60),
        login = str(d, "login", 3, 40).toLowerCase(),
        secret = str(d, "password", 8, 200),
        role = d.role;
      requireThat(
        /^[a-z0-9._-]+$/.test(login),
        "Sign-in names use letters, numbers, dots, dashes or underscores.",
      );
      requireThat(["student", "faculty"].includes(role), "Choose a role.");
      requireThat(
        !(await q("select id from users where login=?", [login])).length,
        "That sign-in name is already taken.",
      );
      await q("insert into users values(?,?,?,?,?)", [
        uid(),
        name,
        login,
        password(secret),
        role,
      ]);
      await audit(
        q,
        u,
        (role === "faculty" ? "Staff" : "Student") + " account created",
        login,
      );
      return {};
    }
    const [target] = await q("select * from users where id=?", [
      str(d, "user"),
    ]);
    requireThat(target && target.role !== "admin", "Choose a staff or student account.");
    if (d.action === "resetPassword") {
      await q("update users set password=? where id=?", [
        password(str(d, "password", 8, 200)),
        target.id,
      ]);
      await q("delete from sessions where uid=?", [target.id]);
      await audit(q, u, "Password reset", target.login);
      return {};
    }
    const role = d.role;
    requireThat(["student", "faculty"].includes(role), "Choose a role.");
    if (role === target.role) return {};
    await q("update users set role=? where id=?", [role, target.id]);
    if (role === "student") {
      // Their open work goes back to the queue for someone else.
      for (const i of await q(
        "select * from issues where assignee=? and status not in ('Resolved','Rejected')",
        [target.id],
      )) {
        await q(
          "update issues set assignee=null,status='Categorized',updated=? where id=?",
          [Date.now(), i.id],
        );
        await event(
          q,
          i.id,
          u.id,
          i.status,
          "Categorized",
          "Handler removed; waiting for new staff",
        );
      }
      await q("update categories set assignee=null where assignee=?", [
        target.id,
      ]);
    }
    await audit(
      q,
      u,
      role === "faculty" ? "Staff access granted" : "Staff access removed",
      target.login,
    );
    return {};
  }
  if (d.action === "route") {
    requireThat(u.role === "admin", "Administrator access required");
    const name = str(d, "category", 2, 80),
      dept = str(d, "department", 2, 80),
      hours = Number(d.hours);
    requireThat(
      Number.isInteger(hours) && hours > 0 && hours <= 720,
      "Choose 1–720 hours",
    );
    if (d.assignee)
      requireThat(
        (
          await q("select id from users where id=? and role='faculty'", [
            d.assignee,
          ])
        ).length,
        "Invalid assignee",
      );
    await q(
      "insert into categories values(?,?,?,?) on conflict(name) do update set department=excluded.department,assignee=excluded.assignee,hours=excluded.hours",
      [name, dept, d.assignee || null, hours],
    );
    await audit(q, u, "Category routing updated", name);
    return {};
  }
  const i = await issue(q, u, str(d, "id"));
  if (d.action === "detail") {
    // Students see their own reports and public events; names stay hidden
    // from them so one student never learns who else reported an issue.
    const student = u.role === "student",
      mine = student ? [u.id] : [];
    const [{ n: affected }] = await q(
      "select count(distinct author) as n from reports where issue=?",
      [i.id],
    );
    const [handler] = await q("select name from users where id=?", [
      i.assignee,
    ]);
    const [linked] = i.linked
      ? await q("select id,num,title from issues where id=?", [i.linked])
      : [];
    return {
      issue: { ...i, affected, handler: handler?.name || null, linkedIssue: linked || null },
      reports: await q(
        "select r.*," +
          (student ? "null" : "au.name") +
          " as author_name from reports r left join users au on au.id=r.author where r.issue=?" +
          (student ? " and r.author=?" : "") +
          " order by r.created",
        [i.id, ...mine],
      ),
      events: await q(
        "select e.*,au.role as actor_role," +
          (student ? "null" : "au.name") +
          " as actor_name from events e left join users au on au.id=e.actor where e.issue=?" +
          (student ? " and (e.private_to is null or e.private_to=?)" : "") +
          " order by e.created,e.id",
        [i.id, ...mine],
      ),
      similar:
        u.role === "admin"
          ? await q(
              "select id,num,title,place,status from issues where id<>? and status not in ('Resolved','Rejected') and (lower(place)=lower(?) or category=?) order by case when lower(place)=lower(?) then 0 else 1 end, updated desc limit 8",
              [i.id, i.place, i.category, i.place],
            )
          : [],
    };
  }
  if (d.action === "note") {
    const note = str(d, "note", 3, 2000);
    if (u.role === "student" && i.status === AWAITING) {
      // The student's answer hands the issue back to staff at the stage it
      // was at before they asked.
      const [asked] = await q(
        "select previous from events where issue=? and status=? and previous<>status order by created desc, id desc limit 1",
        [i.id, AWAITING],
      );
      const back = ["Assigned", "In Progress", "Reopened", "Categorized"].includes(asked?.previous)
        ? asked.previous
        : i.assignee
          ? "Assigned"
          : "Categorized";
      await event(q, i.id, u.id, AWAITING, back, note, u.id);
      await q("update issues set status=?,reminded=0,updated=? where id=?", [back, Date.now(), i.id]);
      return {};
    }
    await event(
      q,
      i.id,
      u.id,
      i.status,
      i.status,
      note,
      u.role === "student" ? u.id : null,
    );
  } else if (d.action === "status") {
    const next = str(d, "status"),
      note = str(d, "note", 3, 1000);
    const open = !["Resolved", "Rejected"].includes(i.status);
    requireThat(
      u.role === "student"
        ? i.status === "Resolved" && next === "Reopened"
        : open &&
            [
              "In Progress",
              "Awaiting Student Information",
              "Resolved",
              ...(u.role === "admin" ? ["Rejected"] : []),
            ].includes(next),
      "Transition unavailable",
    );
    await q("update issues set status=?,fingerprint=?,reminded=0 where id=?", [
      next,
      next === "Reopened" ? null : i.fingerprint,
      i.id,
    ]);
    await event(q, i.id, u.id, i.status, next, note);
  } else if (d.action === "assign") {
    requireThat(u.role === "admin", "Administrator access required");
    const [c] = await q("select * from categories where name=?", [
      str(d, "category"),
    ]);
    requireThat(c, "Approve the category first");
    const staff = d.assignee || c.assignee || null;
    if (staff)
      requireThat(
        (await q("select id from users where id=? and role='faculty'", [staff]))
          .length,
        "Invalid assignee",
      );
    const priority = str(d, "priority");
    requireThat(
      ["Low", "Medium", "High", "Critical"].includes(priority),
      "Invalid priority",
    );
    const state = staff ? "Assigned" : "Categorized";
    await q(
      "update issues set category=?,department=?,assignee=?,priority=?,reason=?,status=?,due=?,reminded=0,fingerprint=null where id=?",
      [
        c.name,
        c.department,
        staff,
        priority,
        "Administrator review",
        state,
        Date.now() + (priority === "Critical" ? 1 : c.hours) * 3600000,
        i.id,
      ],
    );
    await event(
      q,
      i.id,
      u.id,
      i.status,
      state,
      "Reviewed and routed to " + c.department,
    );
  } else if (d.action === "merge" || d.action === "split") {
    requireThat(u.role === "admin", "Administrator access required");
    if (d.action === "merge") {
      const target = await issue(q, u, str(d, "target"));
      requireThat(
        target.id !== i.id && !["Rejected", "Resolved"].includes(target.status),
        "Choose a different open issue",
      );
      await q("update reports set issue=? where issue=?", [target.id, i.id]);
      await q("update events set issue=? where issue=?", [target.id, i.id]);
      await q("update issues set status='Rejected',linked=? where id=?", [
        target.id,
        i.id,
      ]);
      await event(
        q,
        i.id,
        u.id,
        i.status,
        "Rejected",
        "Merged into " + target.id,
      );
      await event(
        q,
        target.id,
        u.id,
        target.status,
        target.status,
        "Consolidated related issue " + i.id,
      );
    } else {
      const [r] = await q("select * from reports where id=? and issue=?", [
        str(d, "report"),
        i.id,
      ]);
      requireThat(r, "Missing report");
      const [{ n }] = await q(
        "select count(*) as n from reports where issue=?",
        [i.id],
      );
      requireThat(Number(n) > 1, "At least two reports required");
      const id = uid();
      await q(
        "insert into issues select ?,title,place,category,department,assignee,status,priority,reason,null,?,?,due,0,id,? from issues where id=?",
        [id, Date.now(), Date.now(), await nextNumber(q), i.id],
      );
      await q("update reports set issue=? where id=?", [id, r.id]);
      await event(q, id, u.id, "", i.status, "Separated from " + i.id);
      await event(q, i.id, u.id, i.status, i.status, "Separated one report");
    }
  } else throw new InputError("Unknown action");
  await q("update issues set updated=? where id=?", [Date.now(), i.id]);
  return {};
}
async function audit(q, u, action, target) {
  await q("insert into admin_log values(?,?,?,?,?)", [
    uid(),
    u.id,
    action,
    target,
    Date.now(),
  ]);
}
export async function reminders(q) {
  const now = Date.now();
  for (const i of await q(
    "select * from issues where due<? and reminded=0 and status not in ('Resolved','Rejected') limit 50",
    [now],
  )) {
    await q("update issues set reminded=1 where id=?", [i.id]);
    await event(
      q,
      i.id,
      null,
      i.status,
      i.status,
      "Overdue · escalated to the campus administrator",
    );
  }
}
