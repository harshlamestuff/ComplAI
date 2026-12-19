import { uid, event, nextNumber } from "./db.mjs";
import { analyze } from "./engine.mjs";
export async function intake(q, user, body, place, linked = null) {
  const categories = await q("select * from categories"),
    x = analyze(body, place, categories);
  const route = categories.find((c) => c.name === x.category);
  const [existing] = x.fingerprint
    ? await q(
        "select * from issues where fingerprint=? and status not in ('Resolved','Rejected')",
        [x.fingerprint],
      )
    : [];
  const now = Date.now(),
    id = existing?.id || uid(),
    assignee = x.spam ? null : route?.assignee || null;
  const status =
    existing?.status ||
    (x.spam || !route ? "Under Review" : assignee ? "Assigned" : "Categorized");
  if (!existing) {
    await q("insert into issues values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", [
      id,
      x.title,
      place,
      x.category,
      route?.department || x.department,
      assignee,
      status,
      x.priority,
      x.reason,
      x.fingerprint,
      now,
      now,
      now + (x.priority === "Critical" ? 1 : route?.hours || 72) * 3600000,
      0,
      linked,
      await nextNumber(q),
    ]);
  }
  await q("insert into reports values(?,?,?,?,?)", [
    uid(),
    id,
    user,
    body,
    now,
  ]);
  if (!existing) {
    await event(q, id, user, "", "Submitted", "Report received");
    await event(
      q,
      id,
      null,
      "Submitted",
      status,
      x.spam
        ? "Flagged for moderation"
        : !route
          ? "Category proposed for review"
          : assignee
            ? "Routed to " + route.department
            : "Ready for assignment",
    );
  } else {
    const [{ n }] = await q(
      "select count(distinct author) as n from reports where issue=?",
      [id],
    );
    const ranks = ["Low", "Medium", "High", "Critical"];
    const priority =
      ranks[
        Math.max(
          ranks.indexOf(existing.priority),
          ranks.indexOf(x.priority),
          Number(n) >= 3 ? 2 : 0,
        )
      ];
    await q("update issues set updated=?,priority=?,reason=? where id=?", [
      now,
      priority,
      priority === existing.priority
        ? existing.reason
        : priority === x.priority
          ? x.reason
          : "Three or more affected students with a confirmed fault",
      id,
    ]);
    await event(q, id, null, status, status, "Related report added");
  }
  return id;
}
