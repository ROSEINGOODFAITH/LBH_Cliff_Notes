/**
 * Creator briefs: evergreen briefs a member can read at any time (not Drops,
 * which open and close). Every word on /key/brief lives here, so a new brief
 * is one more entry in BRIEFS and nothing else.
 *
 * Two lines are filled in when the page renders, so they always match the
 * rest of the app:
 *   {scents}     this month's scents (what David saved in the Back Room, else
 *                KEY_CONFIG.path.monthScents)
 *   {videoBonus} the in-store video bonus (KEY_CONFIG.inStoreVideo.bonusCents)
 */

export interface BriefRule {
  /** Shown bold. */
  rule: string;
  /** Optional second sentence, shown under the rule. */
  note?: string;
}

export interface BriefHook {
  /** Shown in gold small caps. */
  label: string;
  example: string;
  /** The example is a line someone says on camera (shown in quotes); otherwise it describes a shot. */
  quoted: boolean;
}

export interface Brief {
  slug: string;
  /** Small gold line above the title. */
  kicker: string;
  title: string;
  lead: string;
  rules: { title: string; items: BriefRule[] };
  hooks: { title: string; intro: string; items: BriefHook[]; test: string };
  basics: { title: string; items: string[] };
  sendBack: { title: string; items: string[] };
  paid: { title: string; items: string[] };
  /** The button at the bottom. */
  cta: { label: string; href: string };
}

/** DAVID'S FIRST BRIEF (Dec 2026), word for word. */
export const FIRST_BRIEF: Brief = {
  slug: "make-the-moment",
  kicker: "Your first brief",
  title: "Make the moment",
  lead: "Show a moment where a Laurel Bath House scent belongs, and make people want to be in it. The format, the story and the edit are yours.",
  rules: {
    title: "The only rules",
    items: [
      { rule: "No price." },
      { rule: "No pitch." },
      { rule: 'No link or "link in bio".' },
      { rule: "Don't explain the scent.", note: "Let the moment be the reason someone wants it." },
    ],
  },
  hooks: {
    title: "Hooks",
    intro: "A few angles that have worked for scent. A starting point, not a script:",
    items: [
      { label: "Series", example: "Day 14 of wearing a different scent on every date", quoted: true },
      { label: "Curiosity", example: "I'm not telling anyone what perfume this is.", quoted: true },
      { label: "Identity / POV", example: "POV: you smell like a bakery and you're not sorry", quoted: true },
      { label: "Story", example: "My mom asked me to stop wearing this… for the funniest reason", quoted: true },
      { label: "Hot take", example: "I was wrong about vanilla perfumes.", quoted: true },
      { label: "Question", example: "What does 'expensive' smell like to you?", quoted: true },
      { label: "Pattern break", example: "something visually unexpected in the first second", quoted: false },
      { label: "Reaction", example: "someone else's response, a partner, a friend, a stranger", quoted: false },
    ],
    test: "The test we use: if the first two seconds could belong to any brand's video, it isn't the hook yet.",
  },
  basics: {
    title: "The basics",
    items: ["Vertical, captioned, tagged as a paid partnership.", "Any of this month's scents: {scents}."],
  },
  sendBack: {
    title: "What to send back",
    items: ["Your post link, in The Key app, so your sales are tracked.", "The raw clips without captions. We may cut a paid version."],
  },
  paid: {
    title: "How you're paid",
    items: ["Every sale from your link or code, as usual in The Key.", "Filmed inside an Ulta store, it can also qualify for the {videoBonus} in-store video bonus (approved videos only)."],
  },
  cta: { label: "Add your post", href: "/key/submit" },
};

/** Every brief, newest last. The first one is "your first brief". */
export const BRIEFS: Brief[] = [FIRST_BRIEF];

export function findBrief(slug: string | null | undefined): Brief | null {
  return BRIEFS.find((b) => b.slug === slug) ?? null;
}

/** "Cannoli, E-Mochi, Not Vanilla, Pulse" */
export function scentList(names: string[]): string {
  return names.map((n) => n.trim()).filter(Boolean).join(", ");
}

/** A brief with {scents} and {videoBonus} filled in, ready to render. */
export function renderBrief(brief: Brief, ctx: { scents: string[]; videoBonus: string }): Brief {
  const fill = (s: string) => s.replaceAll("{scents}", scentList(ctx.scents)).replaceAll("{videoBonus}", ctx.videoBonus);
  const list = (x: { title: string; items: string[] }) => ({ title: x.title, items: x.items.map(fill) });
  return { ...brief, lead: fill(brief.lead), basics: list(brief.basics), sendBack: list(brief.sendBack), paid: list(brief.paid) };
}

/** All the words of a rendered brief, top to bottom (for tests and checks). */
export function briefText(b: Brief): string {
  return [
    b.kicker,
    b.title,
    b.lead,
    b.rules.title,
    ...b.rules.items.flatMap((r) => [r.rule, r.note ?? ""]),
    b.hooks.title,
    b.hooks.intro,
    ...b.hooks.items.flatMap((h) => [h.label, h.example]),
    b.hooks.test,
    b.basics.title,
    ...b.basics.items,
    b.sendBack.title,
    ...b.sendBack.items,
    b.paid.title,
    ...b.paid.items,
    b.cta.label,
  ]
    .filter(Boolean)
    .join("\n");
}
