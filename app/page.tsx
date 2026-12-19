"use client";
import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { Voice } from "./voice";
import { Icon } from "./icons";
type Row = Record<string, any>;
type View = "home" | "report" | "issue" | "all" | "settings";

/* ---------- Plain-language helpers ---------- */

const ROLE_NAME: Row = { student: "Student", faculty: "Staff", admin: "Admin" };
const PRIORITY_RANK: Row = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const isOpen = (s: string) => !["Resolved", "Rejected"].includes(s);

// What a status means to the person looking at it.
function label(status: string, role: string) {
  const student = role === "student";
  switch (status) {
    case "Submitted":
      return "Reported";
    case "Under Review":
      return student ? "Being checked" : "Needs review";
    case "Categorized":
      return student ? "Waiting for staff" : "No handler yet";
    case "Assigned":
      return student ? "Waiting for staff" : role === "faculty" ? "New" : "Assigned";
    case "Awaiting Student Information":
      return student ? "Question for you" : "Waiting on student";
    case "In Progress":
      return "Being fixed";
    case "Resolved":
      return "Fixed";
    case "Reopened":
      return "Reopened";
    case "Rejected":
      return "Closed";
    default:
      return status;
  }
}
function tone(status: string, role: string) {
  if (status === "Resolved") return "done";
  if (status === "Rejected") return "closed";
  if (status === "In Progress") return "progress";
  const needsMe =
    role === "student"
      ? status === "Awaiting Student Information"
      : role === "faculty"
        ? ["Assigned", "Reopened"].includes(status)
        : ["Under Review", "Categorized"].includes(status);
  return needsMe ? "attention" : "waiting";
}
const FAULT: Row = {
  outage: "not working",
  intermittent: "keeps dropping",
  leak: "leaking",
  slow: "running slow",
  hazard: "safety hazard",
};
function title(t: string) {
  if (t === "Moderation concern") return "Possible spam";
  const [thing, fault] = t.split(" · ");
  const text = fault ? `${thing} ${FAULT[fault] || fault}` : thing.replace(/ concern$/, "");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
const num = (r: Row) => (r.num ? `#${r.num}` : "");
function when(n: any) {
  const d = new Date(Number(n));
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
const overdue = (r: Row, now: number) => isOpen(r.status) && Number(r.due) < now;
const firstName = (s: string) => s.split(" ")[0];

async function api(action: string, data: Row = {}) {
  const r = await fetch("/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, action }),
    }),
    v = await r.json();
  if (!r.ok) throw Error(v.error || "Something went wrong. Try again.");
  return v;
}
function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Row;
}

/* ---------- Small building blocks ---------- */

function Campus() {
  return (
    <div className="campus" aria-hidden="true">
      <div className="sun" />
      <div className="building left" />
      <div className="building center" />
      <div className="building right" />
      <div className="ground" />
    </div>
  );
}
function Status({ s, role }: { s: string; role: string }) {
  return <span className={"state " + tone(s, role)}>{label(s, role)}</span>;
}
function Group({
  heading,
  rows,
  children,
  empty,
}: {
  heading: string;
  rows: Row[];
  children: (r: Row) => ReactNode;
  empty?: string;
}) {
  if (!rows.length && !empty) return null;
  return (
    <section className="group">
      <h2>
        {heading} <span className="count">{rows.length}</span>
      </h2>
      {rows.length ? (
        <div className="list">{rows.map(children)}</div>
      ) : (
        <p className="empty">{empty}</p>
      )}
    </section>
  );
}

/* ---------- Page ---------- */

export default function Page() {
  const [data, setData] = useState<Row | null>(null),
    [view, setView] = useState<View>("home"),
    [from, setFrom] = useState<View>("home"),
    [detail, setDetail] = useState<Row | null>(null),
    [list, setList] = useState<Row | null>(null),
    [filters, setFilters] = useState<Row>({}),
    [page, setPage] = useState(0),
    [tab, setTab] = useState("People"),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(true),
    [body, setBody] = useState(""),
    [seen, setSeen] = useState<Row>({}),
    [edit, setEdit] = useState<Row | null>(null),
    [resetFor, setResetFor] = useState(""),
    drawer = useRef<HTMLDialogElement>(null);

  const seenKey = (u: Row) => "complai-seen-" + u.id;
  async function load() {
    const d = await api("dashboard", { home: true });
    setData(d);
    // First visit on this device: treat what exists now as already seen.
    const stored = localStorage.getItem(seenKey(d.user));
    if (stored) setSeen(JSON.parse(stored));
    else {
      const all = Object.fromEntries(d.rows.map((r: Row) => [r.id, Number(r.activity)]));
      localStorage.setItem(seenKey(d.user), JSON.stringify(all));
      setSeen(all);
    }
    return d;
  }
  async function loadList(f: Row = filters, p = page) {
    setList(await api("dashboard", { ...f, page: p }));
  }
  useEffect(() => {
    load()
      .catch((e) => e.message !== "Sign in to continue" && setError(e.message))
      .finally(() => setBusy(false));
  }, []);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && drawer.current?.close();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  async function run(fn: () => Promise<unknown>, done?: string) {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await fn();
      if (done) setNotice(done);
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Try again");
      return false;
    } finally {
      setBusy(false);
    }
  }
  // Toasts fade on their own; errors stay until the next action.
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(t);
  }, [notice]);
  const replied = (r: Row) => !student && Number(r.replied) === 1;
  function go(v: View) {
    setError("");
    setNotice("");
    setView(v);
    window.scrollTo(0, 0);
    if (v === "home") void run(load);
    if (v === "all") void run(() => loadList(filters, page));
  }
  async function open(id: string) {
    const d = await api("detail", { id });
    setDetail(d);
    if (view !== "issue") setFrom(view);
    setView("issue");
    window.scrollTo(0, 0);
    const last = Math.max(0, ...d.events.map((e: Row) => Number(e.created)));
    const next = { ...seen, [id]: last };
    setSeen(next);
    if (data) localStorage.setItem(seenKey(data.user), JSON.stringify(next));
  }
  async function act(action: string, extra: Row) {
    await api(action, { id: detail?.issue.id, ...extra });
    await load();
    await open(detail!.issue.id);
  }

  const messages = (
    <div aria-live="polite" className="messages toast">
      {error && <div className="alert">{error}</div>}
      {notice && <div className="notice">{notice}</div>}
    </div>
  );

  /* ---------- Sign in ---------- */
  if (!data)
    return (
      <main className="entry">
        <section className="poster">
          <div className="brand">
            <b>
              <Icon name="logo" size={22} />
            </b>
            ComplAI
          </div>
          <div>
            <h1>
              A better campus
              <br />
              starts here.
            </h1>
            <p>Report a problem on campus and see it through to the fix.</p>
          </div>
          <Campus />
        </section>
        <section className="signin">
          <h2>Welcome back</h2>
          <p>Sign in with the name and password your campus admin gave you.</p>
          {messages}
          <form
            onSubmit={(e) => {
              const f = fields(e);
              void run(async () => {
                await api("login", f);
                await load();
              });
            }}
          >
            <label>
              Sign-in name
              <input name="login" autoComplete="username" minLength={3} required autoFocus />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                minLength={8}
                required
              />
            </label>
            <button className="primary" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </form>
          <small className="hint">No account? Ask a campus administrator to create one.</small>
        </section>
      </main>
    );

  const { user, rows, now } = data,
    role: string = user.role,
    student = role === "student",
    staff = role === "faculty",
    admin = role === "admin";
  const isNew = (r: Row) => Number(r.activity) > (seen[r.id] || 0);
  const byUrgency = (a: Row, b: Row) =>
    Number(overdue(b, now)) - Number(overdue(a, now)) ||
    PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] ||
    Number(b.updated) - Number(a.updated);

  function IssueRow(r: Row) {
    const late = !student && overdue(r, now);
    return (
      <button key={r.id} className="row" onClick={() => run(() => open(r.id))}>
        <span className="num">{num(r)}</span>
        <span className="grow">
          <strong>
            {title(r.title)}
            {isNew(r) && (
              <span className="dot" title="New activity">
                <span className="sr">New activity</span>
              </span>
            )}
          </strong>
          <small>
            {r.place}
            {!student && Number(r.affected) > 1 && ` · ${r.affected} students`}
            {admin && ` · ${r.handler || "No handler"}`}
          </small>
        </span>
        {late && <span className="pill Critical">Overdue</span>}
        {!student && <span className={"pill " + r.priority}>{r.priority}</span>}
        {replied(r) ? (
          <span className="state attention">Student replied</span>
        ) : (
          <Status s={r.status} role={role} />
        )}
        <Icon name="chevron" size={18} />
      </button>
    );
  }

  /* ---------- Navigation ---------- */
  const nav: [View, string, string][] = student
    ? [
        ["home", "My reports", "reports"],
        ["report", "Report a problem", "plus"],
      ]
    : staff
      ? [["home", "To-do", "todo"]]
      : [
          ["home", "Inbox", "inbox"],
          ["all", "All issues", "list"],
          ["settings", "Settings", "settings"],
        ];
  const current = view === "issue" ? from : view;
  const backTo = nav.find(([v]) => v === from)?.[1] || "Back";

  /* ---------- Home screens ---------- */
  function StudentHome() {
    const questions = rows.filter((r: Row) => r.status === "Awaiting Student Information");
    const active = rows.filter((r: Row) => isOpen(r.status) && !questions.includes(r));
    const closed = rows.filter((r: Row) => !isOpen(r.status));
    return (
      <>
        <div className="page-head">
          <div>
            <h1>My reports</h1>
            <p>Hi {firstName(user.name)}. Here’s where your reports stand.</p>
          </div>
          <button className="primary" onClick={() => go("report")}>
            <Icon name="plus" size={18} /> Report a problem
          </button>
        </div>
        {!rows.length && (
          <div className="blank">
            <h2>No reports yet</h2>
            <p>Seen something broken on campus? Tell us where it is and what’s wrong.</p>
            <button className="primary" onClick={() => go("report")}>
              Report a problem
            </button>
          </div>
        )}
        {questions.length > 0 && (
          <section className="group callout">
            <h2>Staff need an answer from you</h2>
            <div className="list">{questions.map(IssueRow)}</div>
          </section>
        )}
        {rows.length > 0 && (
          <Group heading="Open" rows={active} empty="Nothing open right now.">
            {IssueRow}
          </Group>
        )}
        <Group heading="Fixed or closed" rows={closed}>
          {IssueRow}
        </Group>
      </>
    );
  }
  function StaffHome() {
    const open = rows.filter((r: Row) => isOpen(r.status)).sort(byUrgency);
    const needs = open.filter(
      (r: Row) => ["Assigned", "Reopened", "Categorized"].includes(r.status) || replied(r),
    );
    const waiting = open.filter((r: Row) => r.status === "Awaiting Student Information");
    const fixing = open.filter((r: Row) => r.status === "In Progress" && !replied(r));
    const done = rows.filter((r: Row) => !isOpen(r.status));
    return (
      <>
        <div className="page-head">
          <div>
            <h1>To-do</h1>
            <p>
              {needs.length
                ? `${needs.length} ${needs.length === 1 ? "issue needs" : "issues need"} you, most urgent first.`
                : "Nothing needs you right now."}
            </p>
          </div>
        </div>
        <Group heading="Needs you" rows={needs} empty="You’re all caught up.">
          {IssueRow}
        </Group>
        <Group heading="Being fixed" rows={fixing}>
          {IssueRow}
        </Group>
        <Group heading="Waiting on a student" rows={waiting}>
          {IssueRow}
        </Group>
        {done.length > 0 && (
          <details className="group">
            <summary>
              Done <span className="count">{done.length}</span>
            </summary>
            <div className="list">{done.map(IssueRow)}</div>
          </details>
        )}
      </>
    );
  }
  function AdminHome() {
    const review = rows.filter((r: Row) => r.status === "Under Review");
    const late = rows
      .filter((r: Row) => overdue(r, now) && r.status !== "Under Review")
      .sort(byUrgency);
    const orphan = rows.filter(
      (r: Row) =>
        isOpen(r.status) && !r.assignee && r.status !== "Under Review" && !overdue(r, now),
    );
    const openCount = rows.filter((r: Row) => isOpen(r.status)).length;
    const clear = !review.length && !late.length && !orphan.length;
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Inbox</h1>
            <p>
              {clear ? "Nothing needs a decision. " : "Things only you can decide. "}
              <button className="link" onClick={() => go("all")}>
                {openCount} open {openCount === 1 ? "issue" : "issues"} in total
              </button>
            </p>
          </div>
        </div>
        {clear && (
          <div className="blank">
            <Icon name="check" size={28} />
            <h2>All clear</h2>
            <p>New reports that need a category, spam and overdue issues show up here.</p>
          </div>
        )}
        <Group heading="Check these reports" rows={review}>
          {IssueRow}
        </Group>
        <Group heading="Overdue" rows={late}>
          {IssueRow}
        </Group>
        <Group heading="No one is handling these" rows={orphan}>
          {IssueRow}
        </Group>
      </>
    );
  }

  /* ---------- Report form ---------- */
  function ReportForm() {
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Report a problem</h1>
            <p>Two things: where it is, and what’s wrong.</p>
          </div>
        </div>
        <form
          className="panel"
          onSubmit={(e) => {
            const f = fields(e);
            void run(async () => {
              const res = await api("submit", { ...f, body });
              setBody("");
              await load();
              await open(res.id);
            }, "Thanks. Your report was sent.");
          }}
        >
          <label>
            Where is it?
            <input required name="place" maxLength={100} placeholder="e.g. Engineering block, room 204" />
          </label>
          <label>
            What’s wrong?
            <textarea
              required
              minLength={12}
              maxLength={4000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="e.g. The projector won’t turn on and our lecture is delayed."
            />
          </label>
          <Voice append={(s) => setBody((v) => (v + " " + s).trim().slice(0, 4000))} />
          <button className="primary" disabled={busy}>
            Send report
          </button>
        </form>
      </>
    );
  }

  /* ---------- Issue page ---------- */
  function IssuePage() {
    const i = detail!.issue;
    const active = isOpen(i.status);
    const lastQuestion = [...detail!.events]
      .reverse()
      .find((e: Row) => e.status === "Awaiting Student Information" && e.previous !== e.status);
    const lastNote = detail!.events[detail!.events.length - 1];
    function who(e: Row) {
      if (e.actor === user.id) return "You";
      if (!e.actor_role) return "ComplAI";
      if (student) return { student: "A student", faculty: "Staff", admin: "Admin" }[e.actor_role as string];
      return e.actor_name;
    }
    const isAnswer = (e: Row) =>
      e.actor_role === "student" && e.previous === "Awaiting Student Information" && e.status !== e.previous;
    const answer = !student && lastNote && isAnswer(lastNote) ? lastNote : null;
    function what(e: Row) {
      if (isAnswer(e)) return "Answered the question";
      if (!e.previous) return e.status === "Submitted" ? "Reported" : label(e.status, role);
      if (e.previous === e.status) return e.private_to ? "Note to staff" : "Update";
      return label(e.status, role);
    }
    const primary =
      i.status === "In Progress" ? "Resolved" : ["Assigned", "Reopened", "Categorized"].includes(i.status) ? "In Progress" : "";
    function StaffActions() {
      return (
        <form
          className="panel composer"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const how = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)?.value;
            const note = String(new FormData(e.currentTarget).get("note") || "").trim();
            const standard: Row = {
              "In Progress": "Work has started.",
              Resolved: "This has been fixed.",
            };
            if (note.length < 3 && !standard[how])
              return setError(
                how === "Awaiting Student Information"
                  ? "Write the question you want to ask."
                  : how === "Rejected"
                    ? "Say why you are closing it. The student will see this."
                    : "Write a message first.",
              );
            void run(
              () =>
                how === "note"
                  ? act("note", { note })
                  : act("status", { status: how, note: note.length >= 3 ? note : standard[how] }),
              how === "note" ? "Update posted." : `Marked as “${label(how, role)}”.`,
            ).then((ok) => ok && form.reset());
          }}
        >
          <label>
            Message to the students
            <textarea name="note" maxLength={1000} placeholder="Optional when starting or fixing. Needed for a question." />
          </label>
          <div className="actions">
            {i.status !== "In Progress" && (
              <button value="In Progress" className={primary === "In Progress" ? "primary" : "secondary"} disabled={busy}>
                Start work
              </button>
            )}
            <button value="Resolved" className={primary === "Resolved" ? "primary" : "secondary"} disabled={busy}>
              <Icon name="check" size={18} /> Mark fixed
            </button>
            <button value="Awaiting Student Information" className="secondary" disabled={busy}>
              Ask the student
            </button>
            <button value="note" className="secondary" disabled={busy}>
              Post update
            </button>
            {admin && (
              <button value="Rejected" className="secondary danger" disabled={busy}>
                Close as not relevant
              </button>
            )}
          </div>
        </form>
      );
    }
    function StudentActions() {
      if (i.status === "Awaiting Student Information")
        return (
          <form
            className="panel callout"
            onSubmit={(e) => {
              const f = fields(e);
              void run(() => act("note", { note: f.note }), "Answer sent to staff.");
            }}
          >
            <h2>Staff asked you</h2>
            {lastQuestion && <p className="quote">“{lastQuestion.note}”</p>}
            <label>
              Your answer
              <textarea name="note" required minLength={3} maxLength={2000} />
            </label>
            <button className="primary" disabled={busy}>
              Send answer
            </button>
          </form>
        );
      if (i.status === "Resolved")
        return (
          <form
            className="panel"
            onSubmit={(e) => {
              const f = fields(e);
              void run(() => act("status", { status: "Reopened", note: f.note }), "Reopened. Staff will take another look.");
            }}
          >
            <h2>Still broken?</h2>
            <label>
              What’s still wrong?
              <textarea name="note" required minLength={3} maxLength={1000} />
            </label>
            <button className="primary" disabled={busy}>
              Reopen
            </button>
          </form>
        );
      if (i.status === "Rejected")
        return (
          <div className="panel">
            <h2>This report was closed</h2>
            <p>{lastNote?.note}</p>
          </div>
        );
      return (
        <details className="panel">
          <summary>Add more details</summary>
          <form
            onSubmit={(e) => {
              const f = fields(e);
              const form = e.currentTarget;
              void run(() => act("note", { note: f.note }), "Sent. Only staff can see it.").then((ok) => ok && form.reset());
            }}
          >
            <label>
              Only staff can see this
              <textarea name="note" required minLength={3} maxLength={2000} />
            </label>
            <button className="primary" disabled={busy}>
              Send to staff
            </button>
          </form>
        </details>
      );
    }
    const faculty = (data!.people as Row[]).filter((p) => p.role === "faculty");
    return (
      <>
        <button className="back link" onClick={() => go(from)}>
          <Icon name="back" size={18} /> {backTo}
        </button>
        <div className="issue-head">
          <span className="num">{num(i)}</span>
          <h1>{title(i.title)}</h1>
          <p className="meta">
            <Status s={i.status} role={role} />
            <span>{i.place}</span>
            {!student && <span className={"pill " + i.priority}>{i.priority}</span>}
            {!student && overdue(i, now) && <span className="pill Critical">Overdue</span>}
          </p>
          {!student && (
            <dl className="facts">
              <div>
                <dt>Handled by</dt>
                <dd>{i.handler || "Nobody yet"}</dd>
              </div>
              <div>
                <dt>Department</dt>
                <dd>{i.department}</dd>
              </div>
              <div>
                <dt>Fix by</dt>
                <dd>{active ? when(i.due) : "Done"}</dd>
              </div>
              <div>
                <dt>Students affected</dt>
                <dd>{i.affected}</dd>
              </div>
            </dl>
          )}
          {i.linkedIssue && (
            <p>
              Split from a longer report.{" "}
              <button className="link" onClick={() => run(() => open(i.linkedIssue.id))}>
                See {num(i.linkedIssue)}
              </button>
            </p>
          )}
        </div>

        {answer && (
          <div className="panel callout">
            <h2>{answer.actor_name || "The student"} answered your question</h2>
            {lastQuestion?.note && <p>Question: “{lastQuestion.note}”</p>}
            <p className="quote">“{answer.note}”</p>
          </div>
        )}
        {student ? StudentActions() : active && i.status !== "Under Review" && StaffActions()}

        {admin && active && (
          <details className="panel" open={i.status === "Under Review"}>
            <summary>{i.status === "Under Review" ? "Approve and send to staff" : "Change category or handler"}</summary>
            <form
              onSubmit={(e) => {
                const f = fields(e);
                void run(() => act("assign", f), "Saved.");
              }}
            >
              <div className="grid">
                <label>
                  Category
                  <select
                    name="category"
                    required
                    defaultValue={data!.categories.some((c: Row) => c.name === i.category) ? i.category : ""}
                  >
                    {!data!.categories.some((c: Row) => c.name === i.category) && (
                      <option value="" disabled>
                        Pick one (suggested: {i.category})
                      </option>
                    )}
                    {data!.categories.map((c: Row) => (
                      <option key={c.name}>{c.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Priority
                  <select name="priority" defaultValue={i.priority}>
                    {["Critical", "High", "Medium", "Low"].map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Handled by
                  <select name="assignee" defaultValue={i.assignee || ""}>
                    <option value="">Category’s usual handler</option>
                    {faculty.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <small>
                No category fits? Add one in{" "}
                <button type="button" className="link" onClick={() => { setTab("Categories"); go("settings"); }}>
                  Settings → Categories
                </button>
                .
              </small>
              <button className="primary" disabled={busy}>
                Save
              </button>
            </form>
          </details>
        )}

        {admin && i.status === "Under Review" && (
          <form
            className="panel"
            onSubmit={(e) => {
              const f = fields(e);
              void run(() => act("status", { status: "Rejected", note: f.note }), "Closed.");
            }}
          >
            <h2>Not a real campus problem?</h2>
            <label>
              Reason (the student sees this)
              <input name="note" required minLength={3} maxLength={300} placeholder="e.g. Advertisement, not a campus issue" />
            </label>
            <button className="secondary danger" disabled={busy}>
              Close it
            </button>
          </form>
        )}

        <h2>{student ? "What you reported" : "What was reported"}</h2>
        {detail!.reports.map((r: Row) => (
          <article key={r.id} className="report">
            <small>
              {r.author_name ? `${r.author_name} · ` : ""}
              {when(r.created)}
            </small>
            <p>{r.body}</p>
            {admin && active && detail!.reports.length > 1 && (
              <button
                className="link"
                onClick={() => run(() => act("split", { report: r.id }), "Moved to its own issue.")}
              >
                Move to its own issue
              </button>
            )}
          </article>
        ))}

        {admin && active && detail!.similar.length > 0 && (
          <details className="panel">
            <summary>Same problem reported twice? Combine</summary>
            <p>All reports move into the issue you pick, and this one closes.</p>
            <div className="list">
              {detail!.similar.map((s: Row) => (
                <div className="row" key={s.id}>
                  <span className="num">{num(s)}</span>
                  <span className="grow">
                    <strong>{title(s.title)}</strong>
                    <small>{s.place}</small>
                  </span>
                  <button
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await api("merge", { id: i.id, target: s.id });
                        await load();
                        await open(s.id);
                      }, `Combined into ${num(s)}.`)
                    }
                  >
                    Combine into {num(s)}
                  </button>
                </div>
              ))}
            </div>
          </details>
        )}

        <h2>History</h2>
        <ol className="timeline">
          {detail!.events.map((e: Row) => (
            <li key={e.id}>
              <small>
                {who(e)} · {when(e.created)}
              </small>
              <strong>{what(e)}</strong>
              {e.note && !["Report received", "Related report added"].includes(e.note) && <p>{e.note}</p>}
              {e.private_to && !isAnswer(e) && (
                <small className="private">{student ? "Only you and staff can see this" : "Only staff can see this"}</small>
              )}
            </li>
          ))}
        </ol>
      </>
    );
  }

  /* ---------- Admin: all issues ---------- */
  function AllIssues() {
    const l = list;
    const total = l ? l.stats.reduce((a: number, r: Row) => a + Number(r.n), 0) : 0;
    const statuses = [
      "Under Review",
      "Categorized",
      "Assigned",
      "In Progress",
      "Awaiting Student Information",
      "Reopened",
      "Resolved",
      "Rejected",
    ];
    return (
      <>
        <div className="page-head">
          <div>
            <h1>All issues</h1>
            <p>{total} {total === 1 ? "issue" : "issues"}{Object.values(filters).some(Boolean) ? " match" : ""}</p>
          </div>
        </div>
        <form
          className="filters"
          onSubmit={(e) => {
            const f = fields(e);
            void run(async () => {
              await loadList(f, 0);
              setFilters(f);
              setPage(0);
            });
          }}
        >
          <label>
            Status
            <select name="status" defaultValue={filters.status || ""}>
              <option value="">Any</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {label(s, "admin")}
                </option>
              ))}
            </select>
          </label>
          <label>
            Category
            <select name="category" defaultValue={filters.category || ""}>
              <option value="">Any</option>
              {data!.categories.map((c: Row) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
          </label>
          <label>
            Priority
            <select name="priority" defaultValue={filters.priority || ""}>
              <option value="">Any</option>
              {["Critical", "High", "Medium", "Low"].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Department
            <select name="department" defaultValue={filters.department || ""}>
              <option value="">Any</option>
              {(Array.from(new Set(data!.categories.map((c: Row) => c.department))) as string[]).map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <button className="primary" disabled={busy}>
            Show
          </button>
          {Object.values(filters).some(Boolean) && (
            <button
              type="button"
              className="link"
              onClick={() =>
                run(async () => {
                  await loadList({}, 0);
                  setFilters({});
                  setPage(0);
                })
              }
            >
              Clear
            </button>
          )}
        </form>
        <div className="list">
          {l?.rows.map(IssueRow)}
          {l && !l.rows.length && <p className="empty">No issues match these filters.</p>}
        </div>
        {total > 12 && (
          <div className="pager">
            <button
              className="secondary"
              disabled={!page || busy}
              onClick={() =>
                run(async () => {
                  await loadList(filters, page - 1);
                  setPage(page - 1);
                })
              }
            >
              Previous
            </button>
            <span>
              Page {page + 1} of {Math.ceil(total / 12)}
            </span>
            <button
              className="secondary"
              disabled={(page + 1) * 12 >= total || busy}
              onClick={() =>
                run(async () => {
                  await loadList(filters, page + 1);
                  setPage(page + 1);
                })
              }
            >
              Next
            </button>
          </div>
        )}
      </>
    );
  }

  /* ---------- Admin: settings ---------- */
  function Settings() {
    const people = data!.people as Row[];
    const faculty = people.filter((p) => p.role === "faculty");
    const save = (action: string, extra: Row, done: string) =>
      run(async () => {
        await api(action, extra);
        await load();
      }, done);
    const byDept: Row = {};
    for (const s of data!.stats as Row[]) {
      const d = (byDept[s.department] ??= { open: 0, fixed: 0, late: 0 });
      if (s.status === "Resolved") d.fixed += Number(s.n);
      else if (s.status !== "Rejected") d.open += Number(s.n);
      d.late += Number(s.overdue);
    }
    return (
      <>
        <div className="page-head">
          <div>
            <h1>Settings</h1>
          </div>
        </div>
        <div className="tabs" role="tablist">
          {["People", "Categories", "Activity"].map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {t}
            </button>
          ))}
        </div>

        {tab === "People" && (
          <>
            <form
              className="panel"
              onSubmit={(e) => {
                const form = e.currentTarget;
                const f = fields(e);
                void save("createUser", f, `Account created for ${f.name}.`).then((ok) => ok && form.reset());
              }}
            >
              <h2>Add a person</h2>
              <div className="grid">
                <label>
                  Full name
                  <input name="name" required minLength={2} maxLength={60} />
                </label>
                <label>
                  Sign-in name
                  <input name="login" required minLength={3} maxLength={40} pattern="[A-Za-z0-9._\-]+" title="Letters, numbers, dots, dashes or underscores" />
                </label>
                <label>
                  Password
                  <input name="password" required minLength={8} placeholder="At least 8 characters" />
                </label>
                <label>
                  Role
                  <select name="role" defaultValue="student">
                    <option value="student">Student</option>
                    <option value="faculty">Staff</option>
                  </select>
                </label>
              </div>
              <button className="primary" disabled={busy}>
                Add person
              </button>
            </form>
            <div className="list">
              {people.map((p) => (
                <div className="row person" key={p.id}>
                  <span className="avatar">{p.name.slice(0, 1)}</span>
                  <span className="grow">
                    <strong>{p.name}</strong>
                    <small>{p.login}</small>
                  </span>
                  <span className={"state role-" + p.role}>{ROLE_NAME[p.role]}</span>
                  {p.role !== "admin" && (
                    <span className="row-actions">
                      {resetFor === p.id ? (
                        <form
                          className="inline"
                          onSubmit={(e) => {
                            const f = fields(e);
                            void save("resetPassword", { user: p.id, password: f.password }, `New password set for ${p.name}.`).then((ok) => ok && setResetFor(""));
                          }}
                        >
                          <input name="password" required minLength={8} placeholder="New password" aria-label={`New password for ${p.name}`} autoFocus />
                          <button className="primary" disabled={busy}>Save</button>
                          <button type="button" className="link" onClick={() => setResetFor("")}>Cancel</button>
                        </form>
                      ) : (
                        <>
                          <button className="link" onClick={() => setResetFor(p.id)}>
                            Reset password
                          </button>
                          <button
                            className="secondary"
                            disabled={busy}
                            onClick={() => {
                              const toStaff = p.role === "student";
                              if (!toStaff && !confirm(`Remove staff access from ${p.name}? Their open issues go back to the queue.`)) return;
                              void save("setRole", { user: p.id, role: toStaff ? "faculty" : "student" }, toStaff ? `${p.name} is now staff.` : `${p.name} is now a student.`);
                            }}
                          >
                            {p.role === "student" ? "Make staff" : "Make student"}
                          </button>
                        </>
                      )}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {tab === "Categories" && (
          <>
            <p>Each category decides which department gets a report, who handles it, and how fast it should be fixed.</p>
            <div className="list">
              {data!.categories.map((c: Row) => (
                <button className="row" key={c.name} onClick={() => setEdit(c)}>
                  <span className="grow">
                    <strong>{c.name}</strong>
                    <small>
                      {c.department} · {faculty.find((p) => p.id === c.assignee)?.name || "No handler"} · fix within {c.hours} h
                    </small>
                  </span>
                  <span className="link">Edit</span>
                </button>
              ))}
            </div>
            <form
              key={edit?.name || "new"}
              className="panel"
              onSubmit={(e) => {
                const f = fields(e);
                void save("route", f, `Saved “${f.category}”.`).then((ok) => ok && setEdit(null));
              }}
            >
              <h2>{edit ? `Edit “${edit.name}”` : "Add a category"}</h2>
              <div className="grid">
                <label>
                  Name
                  <input name="category" required minLength={2} defaultValue={edit?.name} readOnly={!!edit} />
                </label>
                <label>
                  Department
                  <input name="department" required minLength={2} defaultValue={edit?.department} />
                </label>
                <label>
                  Handled by
                  <select name="assignee" defaultValue={edit?.assignee || ""}>
                    <option value="">Nobody (you assign each one)</option>
                    {faculty.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Fix within (hours)
                  <input type="number" name="hours" min={1} max={720} required defaultValue={edit?.hours || 72} />
                </label>
              </div>
              <div className="actions">
                <button className="primary" disabled={busy}>
                  Save category
                </button>
                {edit && (
                  <button type="button" className="link" onClick={() => setEdit(null)}>
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </>
        )}

        {tab === "Activity" && (
          <>
            <h2>By department</h2>
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Department</th>
                  <th scope="col">Open</th>
                  <th scope="col">Overdue</th>
                  <th scope="col">Fixed</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(byDept).map(([d, v]: [string, any]) => (
                  <tr key={d}>
                    <th scope="row">{d}</th>
                    <td>{v.open}</td>
                    <td className={v.late ? "bad" : ""}>{v.late}</td>
                    <td>{v.fixed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h2>Admin changes</h2>
            {data!.auditLog.length ? (
              <ol className="timeline">
                {data!.auditLog.map((r: Row) => (
                  <li key={r.id}>
                    <small>
                      {r.name} · {when(r.created)}
                    </small>
                    <strong>{r.action}</strong>
                    <p>{r.target}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="empty">Account and category changes show up here.</p>
            )}
          </>
        )}
      </>
    );
  }

  /* ---------- Profile drawer ---------- */
  const mine = rows.filter((r: Row) => isOpen(r.status)).length;
  const profile = (
    <dialog
      ref={drawer}
      className="drawer"
      aria-labelledby="profile-title"
      onClick={(e) => e.target === drawer.current && drawer.current?.close()}
    >
      <div className="drawer-body">
        <div className="drawer-head">
          <h2 id="profile-title">Profile</h2>
          <button className="icon-button" aria-label="Close profile" onClick={() => drawer.current?.close()}>
            <Icon name="close" />
          </button>
        </div>
        <div className="me-card">
          <span className="avatar lg">{user.name.slice(0, 1)}</span>
          <div>
            <strong>{user.name}</strong>
            <small>{ROLE_NAME[role]}</small>
          </div>
        </div>
        <dl className="facts">
          <div>
            <dt>Sign-in name</dt>
            <dd>{user.login}</dd>
          </div>
          <div>
            <dt>{student ? "Open reports" : staff ? "Open issues for you" : "Open issues"}</dt>
            <dd>{mine}</dd>
          </div>
        </dl>
        <form
          onSubmit={(e) => {
            const form = e.currentTarget;
            const f = fields(e);
            if (f.next !== f.again) return setError("The new passwords don’t match.");
            void run(async () => {
              await api("password", { current: f.current, next: f.next });
              form.reset();
            }, "Password changed.");
          }}
        >
          <h3>Change password</h3>
          <label>
            Current password
            <input name="current" type="password" required autoComplete="current-password" />
          </label>
          <label>
            New password
            <input name="next" type="password" required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" />
          </label>
          <label>
            New password again
            <input name="again" type="password" required minLength={8} autoComplete="new-password" />
          </label>
          {(error || notice) && (
            <div className="messages">
              {error && <div className="alert">{error}</div>}
              {notice && <div className="notice">{notice}</div>}
            </div>
          )}
          <button className="primary" disabled={busy}>
            Change password
          </button>
        </form>
        {!admin && <small className="hint">Forgot your password? A campus admin can reset it.</small>}
        <button
          className="secondary signout"
          onClick={() =>
            run(async () => {
              await api("logout");
              drawer.current?.close();
              setData(null);
              setDetail(null);
              setView("home");
              setBody("");
            })
          }
        >
          <Icon name="logout" size={18} /> Sign out
        </button>
      </div>
    </dialog>
  );

  return (
    <div className="shell">
      <aside>
        <div className="brand">
          <b>
            <Icon name="logo" size={20} />
          </b>
          ComplAI
        </div>
        <nav aria-label="Main">
          {nav.map(([v, text, icon]) => (
            <button key={v} className={current === v ? "active" : ""} aria-current={current === v ? "page" : undefined} onClick={() => go(v)}>
              <Icon name={icon} /> {text}
            </button>
          ))}
        </nav>
        <button
          className="me"
          aria-haspopup="dialog"
          onClick={() => {
            setError("");
            setNotice("");
            drawer.current?.showModal();
          }}
        >
          <span className="avatar">{user.name.slice(0, 1)}</span>
          <span className="grow">
            <strong>{user.name}</strong>
            <small>{ROLE_NAME[role]}</small>
          </span>
          <Icon name="chevron" size={16} />
        </button>
      </aside>
      <main className="workspace">
        {messages}
        {view === "home" && (student ? StudentHome() : staff ? StaffHome() : AdminHome())}
        {view === "report" && student && ReportForm()}
        {view === "issue" && detail && IssuePage()}
        {view === "all" && admin && AllIssues()}
        {view === "settings" && admin && Settings()}
      </main>
      {profile}
    </div>
  );
}
