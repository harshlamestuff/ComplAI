# ComplAI
## Intelligent campus grievance management

**Problem.** Three students can describe a broken classroom projector in three different ways. Treating the reports independently can create duplicate work for staff. Combining them without retaining each account can hide details, such as lost lecture time.

**Objective.** Convert a natural-language report into a trackable campus issue. Students need a simple intake form and a resolution timeline. Assigned authorities need a scoped work queue. Administrators need visibility across departments and the ability to correct routing and grouping decisions.

### From intake to resolution

1. A student types a report or selects an English audio recording. The optional Whisper speech recognizer produces an editable draft.
2. The server checks for campus concepts and moderation signals. Recognized concepts map to departmental categories. Unfamiliar campus issues enter review under a proposed label.
3. The engine looks for an active issue with the same normalized location, concept and fault. It retains the original text, author and timestamp even when a match is found.
4. The service evaluates safety and disruption signals, applies the category route and records a timeline event. The faculty workspace lists assigned issues and recent changes.
5. The authority adds progress notes or resolves the issue with an explanation. A reporting student can supply evidence or reopen a resolved issue. Administrators can review overdue work and correct group membership.

### System architecture

```text
Student / faculty / administrator browser
  ├─ Optional audio → Whisper Tiny English in a web worker → editable text
  └─ Authenticated request → Next.js server
                               ├─ Session and role checks
                               ├─ Classification and fault matching
                               └─ Transaction → issues, reports and events
                                                  ↓
                                 Scoped dashboards and timelines
```

SQLite supports the local demonstration. The Vercel configuration uses persistent PostgreSQL on Supabase. The database-backed session design avoids paid authentication and email services. The routing engine runs inside the server request. Voice recognition runs on the user's device to keep inference costs out of the hosting budget.

### Observed test results

| Test case | Result |
|---|---|
| Equivalent projector descriptions at Room 204, compared with Room 205 and unknown location | Equivalent descriptions shared a fingerprint only at the same specific location |
| Advertisement, unfamiliar campus concern and exposed wiring | Produced moderation, category proposal and critical priority respectively |
| Two students, two faculty accounts and an administrator exercise a shared issue | Original reports retained, student notes isolated, unrelated faculty denied, affected count correct |
| Resolve, reopen, escalate and split | Reopening was permitted after resolution, repeated overdue checks produced one escalation, and splitting removed the former contributor's access to the original issue |

These are controlled regression cases. They do not measure classification accuracy across real student complaints. The hosted PostgreSQL path and browser voice transcription need demonstration on the chosen deployment and presentation device.

### Engineering trade-offs

Concept and fault rules are explainable and inexpensive. They require vocabulary maintenance and a meaningful location. A location entered two different ways can produce separate issues. Staff can correct a mistaken match. The first model download and on-device inference can be slow, so typed intake works independently. Overdue processing occurs on dashboard access. A campus deployment would need institution-specific privacy, retention and identity policies.

### Team demonstration

Use the seeded local student account to submit an equivalent report, then switch to the assigned faculty account and resolve it. Return to the student timeline to show the resolution. Use a separate student account to demonstrate private submission visibility. The README provides the account details, exact inputs and deployment instructions.

OpenAI Codex assisted with project implementation. OpenAI Whisper supplies the optional speech-recognition model. Each team member should be able to explain the permission checks, consolidation criteria and results before presentation.

