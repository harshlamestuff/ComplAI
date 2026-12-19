import { NextRequest, NextResponse } from "next/server";
import { transaction, digest } from "../../../lib/db.mjs";
import {
  action,
  authenticate,
  login,
  InputError,
  reminders,
} from "../../../lib/service.mjs";
export const runtime = "nodejs";
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host"))
    return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  try {
    const raw = await req.text();
    if (raw.length > 12000)
      return NextResponse.json({ error: "Request too large" }, { status: 413 });
    const d = JSON.parse(raw),
      key = req.cookies.get("complai")?.value;
    return await transaction(async (q: any) => {
      if (["login", "register"].includes(d.action)) {
        const res = await login(
          q,
          d,
          req.headers.get("x-vercel-forwarded-for") || "local",
        );
        if (res.error) return NextResponse.json(res, { status: 400 });
        const out = NextResponse.json({ ok: true });
        out.cookies.set("complai", res.token!, {
          httpOnly: true,
          secure: req.nextUrl.protocol === "https:",
          sameSite: "lax",
          path: "/",
          maxAge: 604800,
        });
        return out;
      }
      const u = await authenticate(q, key);
      if (!u)
        return NextResponse.json(
          { error: "Sign in to continue" },
          { status: 401 },
        );
      if (d.action === "logout") {
        await q("delete from sessions where token=?", [digest(key)]);
        const out = NextResponse.json({ ok: true });
        out.cookies.delete("complai");
        return out;
      }
      if (d.action === "dashboard") await reminders(q);
      return NextResponse.json(await action(q, u, d));
    });
  } catch (e) {
    if (e instanceof InputError || e instanceof SyntaxError)
      return NextResponse.json({ error: e.message }, { status: 400 });
    console.error(
      "Workspace request failed",
      e instanceof Error ? e.name : "Error",
    );
    return NextResponse.json(
      { error: "Workspace unavailable. Check database setup and try again." },
      { status: 503 },
    );
  }
}
