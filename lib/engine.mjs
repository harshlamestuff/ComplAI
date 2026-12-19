export const rules = [
  [
    "Classroom equipment",
    "Facilities",
    "projector|display system|projection",
    "Projector",
  ],
  [
    "Campus network",
    "IT Services",
    "wi[ -]?fi|internet|network|connectivity|online resources",
    "Network",
  ],
  ["Water supply", "Facilities", "tap|water|plumbing|pipe", "Water supply"],
  [
    "Electrical safety",
    "Facilities",
    "exposed wir|sparking|electric shock|power cut|electricity",
    "Electrical system",
  ],
  [
    "Campus safety",
    "Campus Security",
    "harass|assault|unsafe|threat|smoke|fire alarm",
    "Safety",
  ],
  [
    "Examinations",
    "Examination Cell",
    "exam|evaluation|mark sheet|grades?",
    "Examination",
  ],
  [
    "Food quality",
    "Dining Services",
    "canteen|mess food|meal|stale food",
    "Food service",
  ],
  ["Hostel maintenance", "Hostel Office", "hostel|dormitory", "Hostel"],
  ["Library services", "Library", "librar|books?", "Library"],
  ["Transport", "Transport Office", "campus bus|shuttle|bus stop", "Transport"],
  [
    "Academic support",
    "Academic Office",
    "lecture|faculty|syllabus|coursework",
    "Teaching",
  ],
  [
    "Laboratory equipment",
    "Laboratories",
    "lab equipment|microscope|apparatus",
    "Lab equipment",
  ],
];
export const faults = [
  ["intermittent", "disconnect|keeps dropping|unstable|cuts out"],
  [
    "outage",
    "not working|stopped functioning|cannot use|no signal|offline|won.t turn on|no connection|out of order",
  ],
  ["leak", "leak|dripping"],
  ["slow", "slow|lagging"],
  ["hazard", "exposed wir|sparking|electric shock"],
];
export function analyze(body, place, categories = []) {
  const t = body.toLowerCase(),
    loc = place
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const match = rules.find((r) => new RegExp(r[2], "i").test(t));
  const custom = categories.find((c) => t.includes(c.name.toLowerCase()));
  const campus =
    !!match ||
    !!custom ||
    /college|campus|student|classroom|department/.test(t);
  const spam = /buy now|promo code|crypto giveaway/.test(t) || !campus;
  const proposal = t
    .replace(/[^a-z ]/g, " ")
    .split(/\s+/)
    .filter(
      (w) =>
        w.length > 3 &&
        ![
          "campus",
          "college",
          "student",
          "students",
          "there",
          "have",
          "with",
          "that",
          "this",
          "please",
        ].includes(w),
    )
    .slice(0, 3)
    .join(" ");
  const category =
    custom?.name ||
    match?.[0] ||
    (spam ? "Moderation" : proposal || "Campus services");
  const fault = faults.find((f) => new RegExp(f[1]).test(t))?.[0];
  const critical =
    /exposed wir|sparking|electric shock|assault|on fire|gas leak|death threat/.test(
      t,
    );
  const high = /exam|injur|urgent|cancelled|delay|repeated|weeks/.test(t);
  const priority = critical
    ? "Critical"
    : high
      ? "High"
      : fault
        ? "Medium"
        : "Low";
  return {
    category,
    department: custom?.department || match?.[1] || "Campus office",
    spam,
    proposal: !spam && !match && !custom,
    priority,
    reason: critical
      ? "Immediate safety concern"
      : high
        ? "Disruption, urgency or recurrence reported"
        : fault
          ? "Service fault identified"
          : "Routine review",
    title: (match?.[3] || category) + (fault ? " · " + fault : " concern"),
    fingerprint:
      !spam &&
      fault &&
      match &&
      loc.length > 2 &&
      !["unknown", "campus", "college", "classroom"].includes(loc)
        ? [category, loc, fault].join("|")
        : null,
  };
}
