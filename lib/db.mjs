import { readFileSync, mkdirSync } from "node:fs";
import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
  randomUUID,
} from "node:crypto";
export const uid = () => randomUUID();
export const digest = (s) => createHash("sha256").update(s).digest("hex");
export function password(s, salt = randomBytes(16).toString("hex")) {
  return salt + ":" + scryptSync(s, salt, 64).toString("hex");
}
export function matches(s, hash) {
  return timingSafeEqual(
    Buffer.from(password(s, hash.split(":")[0])),
    Buffer.from(hash),
  );
}
let pool,
  sqlite,
  queue = Promise.resolve();
export async function transaction(fn) {
  if (process.env.DATABASE_URL) {
    const { Pool } = await import("pg");
    pool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(940187)");
      const result = await fn(async (sql, args = []) => {
        let i = 0;
        return (
          await c.query(
            sql.replace(/\?/g, () => "$" + ++i),
            args,
          )
        ).rows;
      });
      await c.query("COMMIT");
      return result;
    } catch (e) {
      await c.query("ROLLBACK");
      throw e;
    } finally {
      c.release();
    }
  }
  if (process.env.VERCEL)
    throw Error("Configure DATABASE_URL before using ComplAI on Vercel.");
  const run = async () => {
    if (!sqlite) {
      const { DatabaseSync } = await import("node:sqlite");
      mkdirSync(".local", { recursive: true });
      sqlite = new DatabaseSync(".local/complai.db");
      sqlite.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000");
    }
    sqlite.exec("BEGIN IMMEDIATE");
    try {
      const value = await fn(async (sql, args = []) =>
        sqlite.prepare(sql).all(...args),
      );
      sqlite.exec("COMMIT");
      return value;
    } catch (e) {
      sqlite.exec("ROLLBACK");
      throw e;
    }
  };
  const task = queue.then(run);
  queue = task.catch(() => {});
  return task;
}
export async function migrate(q) {
  for (const sql of readFileSync("lib/schema.sql", "utf8")
    .split(";")
    .filter((s) => s.trim()))
    await q(sql);
  // Short issue numbers (#1001…) for databases created before they existed.
  if (process.env.DATABASE_URL)
    await q("alter table issues add column if not exists num integer");
  else if (
    !(await q("select name from pragma_table_info('issues') where name='num'"))
      .length
  )
    await q("alter table issues add column num integer");
  let n = await nextNumber(q);
  for (const r of await q(
    "select id from issues where num is null order by created, id",
  ))
    await q("update issues set num=? where id=?", [n++, r.id]);
  await q("create unique index if not exists issue_num on issues(num)");
}
// Writes are serialized (immediate transaction / advisory lock), so max+1 is safe.
export async function nextNumber(q) {
  const [r] = await q("select coalesce(max(num),1000) as n from issues");
  return Number(r.n) + 1;
}
export async function event(
  q,
  i,
  actor,
  previous,
  status,
  note,
  privateTo = null,
) {
  // Timelines sort by time then id; ids are random, so keep each issue's
  // event times strictly increasing to preserve insertion order.
  const [last] = await q("select max(created) as m from events where issue=?", [
    i,
  ]);
  await q("insert into events values(?,?,?,?,?,?,?,?)", [
    uid(),
    i,
    actor,
    previous,
    status,
    note,
    Math.max(Date.now(), Number(last?.m ?? 0) + 1),
    privateTo,
  ]);
}
export async function close() {
  await pool?.end();
}
