/**
 * The "What not to do" guide: every word on /key/guide lives here, so the
 * copy can be read, tested and changed in one place.
 *
 * Copy rules (checked in tests/key-guide.test.ts): no percentages or dollar
 * figures; no health, pheromone or "makes people want you" claims; nothing
 * about other brands; no promises about earnings; nothing that has a creator
 * film someone who has not said yes.
 */
import type { GuideIconName } from "@/components/key/guide-icons";

export interface NotThis {
  icon: GuideIconName;
  not: string;
  tryThis: string;
}

export interface Hook {
  /** The feeling it goes for. */
  feel: "Curiosity" | "Memory" | "Attraction" | "Confidence" | "Surprise";
  scent: string;
  line: string;
}

export interface Angle {
  icon: GuideIconName;
  name: string;
  line: string;
}

export const GUIDE = {
  title: ["What ", "not", " to do."],
  intro: "Skim it. Then go film.",

  dont: {
    n: 1,
    icon: "megaphone" as GuideIconName,
    short: "Don't sell",
    title: "Don't be generic or salesy.",
    sub: "People scroll past an ad. They stop for a person.",
    cards: [
      { icon: "label", not: "Reading the notes off the label.", tryThis: "Say what it reminds you of. One memory beats ten notes." },
      { icon: "quote", not: "Opening with “use my code.”", tryThis: "Open with the moment. Your link comes last." },
      { icon: "megaphone", not: "“Obsessed.” “Game changer.” “Must-have.”", tryThis: "Your own words. The way you'd text a friend." },
      { icon: "frame", not: "A flat product shot with a voiceover.", tryThis: "A face. A reaction. A real room." },
      { icon: "heart", not: "Pretending you love all of them.", tryThis: "Pick the one you'd actually wear. Say why." },
    ] as NotThis[],
  },

  hooks: {
    n: 2,
    icon: "hook" as GuideIconName,
    short: "Hooks",
    title: "Hooks to test.",
    sub: "Grab a feeling in the first two seconds. Make them yours.",
    list: [
      { feel: "Curiosity", scent: "Contact Sports", line: "The last time a stranger stopped me to ask what I was wearing, it was this." },
      { feel: "Surprise", scent: "Rocket Man", line: "I sprayed this on him and didn't tell him which one. Watch his face." },
      { feel: "Attraction", scent: "Not Vanilla", line: "This smells like the person you had a crush on." },
      { feel: "Surprise", scent: "Any scent", line: "My roommate guesses the price. Blind." },
      { feel: "Curiosity", scent: "Pulse", line: "I asked a stranger in Ulta to pick my scent. She picked this one." },
      { feel: "Curiosity", scent: "Not Vanilla", line: "It's called Not Vanilla. So I made my mom guess what it is." },
      { feel: "Surprise", scent: "Cannoli", line: "I wear a dessert to work. Nobody has guessed which one." },
      { feel: "Memory", scent: "E-Mochi", line: "One spray of E-Mochi and I was back in one very specific summer. Storytime." },
      { feel: "Confidence", scent: "Rocket Man", line: "The one I put on when I need to walk in like I own the place." },
      { feel: "Confidence", scent: "Contact Sports", line: "Five travelers. Only one lives in my gym bag. Guess which." },
    ] as Hook[],
  },

  angles: {
    n: 3,
    icon: "angle" as GuideIconName,
    short: "Angles",
    title: "Angles and perspectives.",
    sub: "Same bottle. A different way in.",
    list: [
      { icon: "face", name: "The reaction", line: "Film someone else's face on the first sniff." },
      { icon: "shelf", name: "The Ulta aisle hunt", line: "Show where it sits on the shelf." },
      { icon: "rank", name: "The ranking", line: "Rank the five travelers. Defend last place." },
      { icon: "memory", name: "The memory", line: "Who does this smell like? Tell that story." },
      { icon: "bag", name: "The routine", line: "Gym bag, car, desk. Where it lives in your day." },
      { icon: "handoff", name: "The hand-off", line: "Give it to a friend. Say nothing. Wait." },
      { icon: "day", name: "The before and after", line: "One day. Morning spray, night check-in." },
      { icon: "blind", name: "The blind test", line: "Cover the labels. Let them pick." },
    ] as Angle[],
    note: "Filming someone else? Ask them first.",
  },

  always: {
    title: "Always",
    items: [
      { icon: "hash" as GuideIconName, line: "Tag #ad." },
      { icon: "qr" as GuideIconName, line: "Show your Key QR for two seconds." },
      { icon: "link" as GuideIconName, line: "Share your link, not just the code." },
    ],
  },
} as const;

/** The whole guide as plain text, top to bottom (for review and the copy checks). */
export function guideText(): string {
  const g = GUIDE;
  const out: string[] = [g.title.join(""), g.intro, ""];
  out.push(`${g.dont.n}. ${g.dont.title}`, g.dont.sub);
  for (const c of g.dont.cards) out.push(`  Not this: ${c.not}`, `  Try this: ${c.tryThis}`);
  out.push("", `${g.hooks.n}. ${g.hooks.title}`, g.hooks.sub);
  for (const h of g.hooks.list) out.push(`  "${h.line}" (${h.feel} · ${h.scent})`);
  out.push("", `${g.angles.n}. ${g.angles.title}`, g.angles.sub);
  for (const a of g.angles.list) out.push(`  ${a.name}: ${a.line}`);
  out.push(`  ${g.angles.note}`, "", g.always.title);
  for (const a of g.always.items) out.push(`  ${a.line}`);
  return out.join("\n");
}
