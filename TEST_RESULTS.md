# ComplAI tester manual — results

> Note: the QA accounts below were from that test run and have since been wiped. Current demo logins are in the README.

**Summary:** 28 of 29 pass (two after fixes). Case 29 (Vercel) is deferred.

**Tester:** Claude (automated run) · **Date:** 18 Dec 2026 · **Environment:** macOS arm64, Node 24.9.0, local SQLite, `npm start` on http://localhost:3000. Browser: Claude desktop in-app browser (Chromium).
**Run suffix:** `C18`. Test accounts: `qa.student.c18`, `qa.student3.c18`, `qa.staff.c18` (now faculty). Their password is in the run script, not in this file.

**P** = `75cd550e-69de-4163-b73f-8a1450ae9b7e` (QA Lab C18) · **Q** = `98430c4f-27e4-4c72-99cb-fb24f7cbb1c8` (QA Lab C18 Annex)

Cases 2–24 were driven through the app's own `/api/workspace` endpoint with separate sessions per user. The UI-specific parts (forms, layout, keyboard, pagination, voice, role navigation) were checked in the browser.

| # | Case | Result | Notes |
|---|---|---|---|
| 1 | Launch the local app | Pass | Needed `npm ci` because `node_modules` held Windows binaries. "Welcome back" shown. Student overview lists the seeded projector, network and water issues. |
| 2 | Sign-in and registration | Pass | Wrong password rejected. Duplicate `qa.student.c18` declined. New student starts empty. |
| 3 | Independent sessions | Pass | Roles shown as Student/Faculty/Admin workspace. Only the student nav has New report. Only admin has Administration. The API refuses faculty submissions. |
| 4 | Submit as student A | **Pass after fix** | Projector · outage, Facilities, Medium, due date, 1 affected, Assigned. **Finding:** on about half of issues the timeline listed "Submitted → Assigned" *above* "Submitted". Fixed; see below. |
| 5 | Group a second report | **Pass after fix** | ID matched P, 2 affected, High, private wording correct. **Finding:** the clause "Lectures are delayed" also opened a separate *Teaching concern* issue (Academic support). Fixed; see below. |
| 6 | Count people / volume | Pass | B's repeat added a 3rd submission and P stayed at 2 affected. Volume room: Medium → Medium → High on the 3rd distinct student. |
| 7 | Different rooms separate | Pass | Q ≠ P, each with its own history. |
| 8 | Ask for information | Pass | P in faculty queue. A and B see the request. Timeline shows status, time and faculty role. |
| 9 | Private reply, public update | Pass | B's note visible to faculty and B, not A (also not in A's Updates). Both students see the progress note and In Progress. |
| 10 | Resolve and reopen | Pass | Resolved then Reopened, in order. Student reopen blocked on unresolved issues. |
| 11 | Validate required fields | Pass | Browser blocks a blank location and "Broken" (minimum 12 characters). The API also rejects both. No issue added. |
| 12 | Compare fault types | Pass | Both Campus network. Intermittent and slow have distinct IDs. The two slow reports group. |
| 13 | Unknown location / routine | Pass | Two "unknown" reports stay separate. The Reading Hall library request is Low. |
| 14 | Safety escalation | Pass | Critical, "Immediate safety concern", due 1.00 h after submission. |
| 15 | Secondary concerns | Pass | Projector report keeps the full text. A separate water issue links to the projector issue ID. |
| 16 | Moderate content | Pass | Under Review, original kept, then Rejected with the explanation in the student timeline. |
| 17 | Approve proposed category | Pass | Proposed "bicycle racks missing" → Bicycle parking / Campus Services / High. A new "bicycle parking" report auto-routed (Assigned, 24 h). |
| 18 | Grant faculty access | Pass | `qa.staff.c18` became faculty. P hidden. Q visible after reassignment. Original faculty lost Q. Grant is in the admin log. |
| 19 | Change category defaults | Pass | Re-routed to the new authority with a 48 h target. Admin log shows actor, time and category. Review and route overrode an individual issue. |
| 20 | Separate and merge | Pass | Split created a new ID and moved B's original. B lost access to the master. Merge restored both, was recorded, and closed the source as Rejected. Each student sees only their own text. |
| 21 | Registers and statistics | Pass | Every listed or Updates issue opens for student, faculty and admin. Filters apply. Incompatible filters give an empty result. Clearing restores the list. Statistics show department, category, authority, priority, status and count. |
| 22 | Pagination | Pass | UI shows 12 / 12 / 3. Previous is disabled on page 1 and Next on the last page. Page 1 is restored after going back. |
| 23 | Overdue escalation | Pass | Issue `b70d7653-…` (1-hour category `QA Overdue C18`), due time moved 1 min into the past instead of waiting an hour. Overdue count 0 → 1 (API and faculty Overview tile). Exactly **one** escalation event after 3 dashboard loads and 2 page refreshes. Shown in Updates and the issue timeline. |
| 24 | Persistence and sign-out | Pass | After stop and restart, P is still In Progress with 3 originals and 11+ events. The faculty grant and B's private note persisted. A signed-out reload shows the sign-in screen. |
| 25 | Transcribe a recording | Pass | A 3 s macOS-TTS recording gave "The projector is not working in Room 204." in about 8 s, including the first model download, with no errors. The edited text was stored verbatim. |
| 26 | Audio failure | Pass | A 152 s recording showed "Choose up to 90 seconds of audio." A 13 MB file (built in-page, because the upload tool caps at 10 MB) showed "Choose a file under 12 MB." A typed report then submitted normally with that file still attached. |
| 27 | Narrow screen and keyboard | Pass | At 375×812: sign-in, nav, submit, timeline and sign-out all reachable with no overlap. Desktop: Tab, Shift+Tab and Enter work, with a visible 3px focus outline. Issue rows are buttons. |
| 28 | Automated checks | Pass | `npm test`: 3/3 pass. `npm run build` succeeds. |
| 29 | Vercel | Deferred | No hosted deployment available. |

## Fixes applied

### Case 5: spurious issue from an impact clause

`lib/service.mjs`: a later clause that only states the impact of the first problem (delay, cancel, disrupt, interrupt, postpone) and names no fault of its own no longer opens a separate linked issue. Genuine second concerns such as case 15's water leak still split off. `lib/engine.mjs` now exports `faults` for this check.

### Case 4/26: timeline order was a coin flip

One submission writes "Submitted" and "Submitted → Assigned" in the same millisecond. The timeline sorts by time, then by event ID, and IDs are random UUIDs, so the order was random. In the demo database, 17 of 31 issues showed it backwards. `event()` in `lib/db.mjs` now gives each issue's events strictly increasing times (at least 1 ms after its latest event). Writes are already serialized on SQLite and PostgreSQL, so this is safe on both. Live check: 10/10 new issues list in the right order. Existing data was then repaired as well: in all 32 same-millisecond pairs the opening event kept its time and its partner moved 1 ms later (34 events re-timed). The 18 issues that displayed backwards (the 17 above plus one split-off issue) now read correctly, with no ties left. Backup taken first. The only timeline that doesn't start with its opening event is the case 20 merge source, whose history moved to the target by design.

### Sidebar scrolled away with the page

The sidebar was a plain grid item, so it stretched to the page's full height and scrolled off. Sign out ended up at the very bottom of long pages. `app/styles.css` now makes it `position: sticky` and one screen tall (`100dvh`), with its own scrolling if needed. At phone width the top bar is pinned and only as tall as its content, which also keeps its absolutely positioned Sign out on screen. Checked in the browser: desktop and 375×812 both keep the nav and Sign out visible after scrolling.

### Tests

`scripts/test.mjs` has new assertions inside the existing third test (still three tests): timeline order, no Academic support issue from an impact clause, and the water concern still linked. The water-leak check was first placed mid-test, where it made an original dashboard assertion flaky; it now runs at the end of the test. Result: **50/50 runs pass**. With the ordering fix reverted, the suite fails 9 of 20 runs, so it catches the bug.

Issues created before the fix remain in the demo database: two "Teaching concern" issues at QA Lab C18.
