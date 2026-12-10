import type { ReactNode } from "react";
import { KEY_CONFIG } from "@/lib/key/config";
import { potRateLabel, potSaleLine, type PotStanding } from "@/lib/key/bonus";
import { keyDay, startOfKeyDay } from "@/lib/key/time";
import { formatMoney } from "@/lib/key/money";

/**
 * THE POT — everything the Army screen shows about the LBH Funded Quarterly
 * Bonus: a brushed-gold pot that fills with coins as the pot grows, the
 * three-step explanation, the pay-date chip, the member's own place, and the
 * "How the pot works" disclosure.
 *
 * CREATOR COPY RULE (David, Dec 2026): show the pot's rate, read from config
 * through potRateLabel(), and always say that Laurel Bath House adds it on top
 * of what creators earn. Other members' dollars are still never shown.
 */

const SERIF = "'Instrument Serif', Georgia, serif";
const MONO = "'Geist Mono', ui-monospace, monospace";
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/* ------------------------------------------------------------- the drawing */

const FILL_NAMES = ["empty", "with the first coins in it", "filling up with coins", "full of coins", "overflowing with coins"];

function Coin({ x, y, id, rx = 14, tilt = 0, dim }: { x: number; y: number; id: string; rx?: number; tilt?: number; dim?: boolean }) {
  const ry = rx * 0.4;
  return (
    <g transform={tilt ? `rotate(${tilt} ${x} ${y})` : undefined} opacity={dim ? 0.72 : 1}>
      <ellipse cx={x} cy={y + 3} rx={rx} ry={ry} fill="#7d5e26" />
      <ellipse cx={x} cy={y} rx={rx} ry={ry} fill={`url(#${id}-c)`} stroke="#7d5e26" strokeWidth=".7" />
      <ellipse cx={x} cy={y} rx={rx - 3.6} ry={ry - 1.7} fill="none" stroke="rgba(125,94,38,.75)" strokeWidth=".7" />
    </g>
  );
}

/** One row of the coin pile: `count` coins centred on the pot, with a little wobble so it reads as a heap. */
function row(y: number, count: number, step = 17): Array<{ x: number; y: number; tilt: number }> {
  return Array.from({ length: count }, (_, i) => {
    const x = 120 + (i - (count - 1) / 2) * step;
    return { x: x + ((i * 7 + count) % 3) - 1, y: y + ((i + count) % 2 ? 0.8 : -0.6), tilt: ((i * 5 + count * 3) % 5) * 3 - 6 };
  });
}

/**
 * The pot: an original brushed-gold cauldron in the same gold as the key.
 * `level` 0 = empty … 4 = overflowing (see potFillLevel in lib/key/bonus).
 */
export function PotArt({ level, width = 216, id = "pot" }: { level: number; width?: number; id?: string }) {
  const lv = Math.max(0, Math.min(4, Math.floor(level)));
  // Coins inside the mouth (clipped to it): a few deep down, then a full layer.
  const inside = lv === 1 ? [{ x: 97, y: 96, tilt: -4 }, { x: 124, y: 98, tilt: 3 }, { x: 147, y: 94, tilt: -2 }] : lv >= 2 ? [...row(87, 7, 19), ...row(96, 6, 19)] : [];
  // Coins heaped above the rim.
  const heapRows = lv === 3 ? [6, 5, 4, 3, 2] : lv >= 4 ? [7, 6, 5, 4, 3, 2, 1] : [];
  const heap = heapRows.flatMap((count, k) => row(85 - k * 7, count));
  // Only as much headroom above the rim as the pile needs, so the amount sits close to the pot.
  const top = lv >= 4 ? 0 : lv === 3 ? 36 : 64;
  return (
    <svg width={width} height={Math.round((width * (214 - top)) / 240)} viewBox={`0 ${top} 240 ${214 - top}`} role="img" aria-label={`A gold pot, ${FILL_NAMES[lv]}`} style={{ display: "block", overflow: "visible" }}>
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="1" y2=".4">
          <stop offset="0" stopColor="#7d5e26" />
          <stop offset=".17" stopColor="#e8cd8a" />
          <stop offset=".33" stopColor="#a9823a" />
          <stop offset=".5" stopColor="#f7e6b3" />
          <stop offset=".67" stopColor="#b08a40" />
          <stop offset=".83" stopColor="#e2c47c" />
          <stop offset="1" stopColor="#8a6a2e" />
        </linearGradient>
        <linearGradient id={`${id}-side`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#1a1206" stopOpacity=".62" />
          <stop offset=".22" stopColor="#1a1206" stopOpacity="0" />
          <stop offset=".78" stopColor="#1a1206" stopOpacity="0" />
          <stop offset="1" stopColor="#1a1206" stopOpacity=".66" />
        </linearGradient>
        <linearGradient id={`${id}-base`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1a1206" stopOpacity="0" />
          <stop offset=".55" stopColor="#1a1206" stopOpacity="0" />
          <stop offset="1" stopColor="#1a1206" stopOpacity=".6" />
        </linearGradient>
        <radialGradient id={`${id}-in`} cx=".5" cy=".2" r=".9">
          <stop offset="0" stopColor="#2a1e0a" />
          <stop offset="1" stopColor="#050403" />
        </radialGradient>
        <linearGradient id={`${id}-c`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fbeec4" />
          <stop offset=".5" stopColor="#e2c47c" />
          <stop offset="1" stopColor="#a9823a" />
        </linearGradient>
        <clipPath id={`${id}-mouth`}>
          <ellipse cx="120" cy="92" rx="79" ry="12.5" />
        </clipPath>
      </defs>

      {/* feet */}
      <path d="M62 184h22l-4 16H68zM109 190h22l-3 14h-16zM156 184h22l-6 16h-12z" fill={`url(#${id}-g)`} stroke="#5e4518" strokeWidth=".8" />
      {/* handles */}
      <circle cx="29" cy="118" r="12" fill="none" stroke="#5e4518" strokeWidth="7.4" />
      <circle cx="29" cy="118" r="12" fill="none" stroke={`url(#${id}-g)`} strokeWidth="5.6" />
      <circle cx="211" cy="118" r="12" fill="none" stroke="#5e4518" strokeWidth="7.4" />
      <circle cx="211" cy="118" r="12" fill="none" stroke={`url(#${id}-g)`} strokeWidth="5.6" />
      {/* belly */}
      <path d="M36 92C19 120 28 168 70 190h100c42-22 51-70 34-98z" fill={`url(#${id}-g)`} stroke="#5e4518" strokeWidth="1" />
      <path d="M36 92C19 120 28 168 70 190h100c42-22 51-70 34-98z" fill={`url(#${id}-side)`} />
      <path d="M36 92C19 120 28 168 70 190h100c42-22 51-70 34-98z" fill={`url(#${id}-base)`} />
      <path d="M33 124c26 9 148 9 174 0" fill="none" stroke="#5e4518" strokeWidth=".9" strokeDasharray="1.5 3" />
      <path d="M52 108c-8 22-3 48 14 66" fill="none" stroke="rgba(255,248,226,.5)" strokeWidth="3" strokeLinecap="round" />
      <text x="120" y="158" textAnchor="middle" fontFamily={MONO} fontSize="13" letterSpacing="5" fill="rgba(255,244,214,.6)">
        LBH
      </text>
      <text x="120" y="156.8" textAnchor="middle" fontFamily={MONO} fontSize="13" letterSpacing="5" fill="#4a3510">
        LBH
      </text>
      {/* rim (back) + the mouth */}
      <ellipse cx="120" cy="92" rx="90" ry="17.5" fill={`url(#${id}-g)`} stroke="#5e4518" strokeWidth="1" />
      <ellipse cx="120" cy="92" rx="79" ry="12.5" fill={`url(#${id}-in)`} stroke="#5e4518" strokeWidth=".8" />
      <g clipPath={`url(#${id}-mouth)`}>
        {inside.map((c, i) => (
          <Coin key={`i${i}`} {...c} id={id} dim={lv === 1} />
        ))}
        {lv === 1 && <ellipse cx="120" cy="84" rx="79" ry="9" fill="#050403" opacity=".55" />}
      </g>
      {heap.map((c, i) => (
        <Coin key={`h${i}`} {...c} id={id} />
      ))}
      {/* rim (front lip) sits over the foot of the pile */}
      <path d="M30 92a90 17.5 0 0 0 180 0h-11a79 12.5 0 0 1-158 0z" fill={`url(#${id}-g)`} stroke="#5e4518" strokeWidth=".8" />
      <path d="M36 97c30 13 138 13 168 0" fill="none" stroke="rgba(255,248,226,.55)" strokeWidth="1.4" strokeLinecap="round" />
      {lv >= 4 && (
        <>
          {/* coins that didn't fit + a few glints */}
          <Coin x={20} y={198} id={id} tilt={-8} />
          <Coin x={38} y={203} id={id} tilt={5} />
          <Coin x={214} y={200} id={id} tilt={7} />
          <Coin x={198} y={205} id={id} tilt={-4} />
          <Coin x={186} y={70} id={id} rx={11} tilt={24} />
          <path d="M52 40l2.4 7.6L62 50l-7.6 2.4L52 60l-2.4-7.6L42 50l7.6-2.4zM192 26l1.8 5.2L199 33l-5.2 1.8L192 40l-1.8-5.2L185 33l5.2-1.8zM166 6l1.4 3.6L171 11l-3.6 1.4L166 16l-1.4-3.6L161 11l3.6-1.4z" fill="#fbeec4" />
        </>
      )}
      {lv === 3 && <path d="M180 46l1.8 5.2L187 53l-5.2 1.8L180 60l-1.8-5.2L173 53l5.2-1.8z" fill="#fbeec4" />}
    </svg>
  );
}

/* ------------------------------------------------------------------- hero */

/**
 * The hero: the live amount, "in the pot", and the pot itself. The whole
 * thing is the page heading, so a screen reader hears "$1,420.35 in the pot".
 */
export function PotHero({ potCents, level }: { potCents: number; level: number }) {
  const empty = potCents <= 0;
  // Exact to the cent ("$1,420.35"), so a long amount steps down to stay on one line on a phone.
  const amount = formatMoney(Math.max(0, potCents));
  return (
    <div className="flex flex-col items-center" style={{ gap: 0, textAlign: "center" }}>
      <span className="flex items-center" style={{ gap: 6 }}>
        <span className="k-dot" aria-hidden="true" />
        <span className="k-cap k-cap-b k-goldt">{KEY_CONFIG.terms.quarterlyBonus}</span>
      </span>
      <h1 className="flex flex-col items-center" style={{ margin: "6px 0 0", fontWeight: 400 }}>
        <span className="k-ser k-goldt" style={{ fontSize: amount.length > 10 ? 52 : amount.length > 7 ? 64 : 84, lineHeight: "84px", fontVariantNumeric: "lining-nums", whiteSpace: "nowrap" }}>
          {amount}
        </span>
        <span className="k-ser k-it" style={{ fontSize: 26, lineHeight: "28px", color: "#f2e8d5" }}>
          in the pot
        </span>
      </h1>
      <div className="k-glow" style={{ marginTop: 14, lineHeight: 0 }}>
        <PotArt level={level} />
      </div>
      <p style={{ margin: "12px 0 0", fontSize: 15, lineHeight: "21px", color: "#f2e8d5", textWrap: "balance" }}>
        Laurel Bath House adds <b className="k-goldt">{potRateLabel()}</b> of every sale to the pot.
        <br />
        On top of what you earn.
      </p>
      {empty && <p style={{ margin: "6px 0 0", fontSize: 14, lineHeight: "20px", color: "#cfc5b4" }}>The first bottle starts the pot.</p>}
    </div>
  );
}

/* ------------------------------------------------------------- three steps */

const ICON = { width: 44, height: 44, viewBox: "0 0 44 44", fill: "none", stroke: "#e6c780", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

/** A bottle dropping into the pot. */
function IconBottleIn() {
  return (
    <svg {...ICON}>
      <rect x="18.5" y="3" width="7" height="3.6" rx="1" />
      <rect x="15.5" y="6.6" width="13" height="12" rx="2.4" />
      <path d="M22 21.5v5M19.4 24.3l2.6 2.6 2.6-2.6" />
      <ellipse cx="22" cy="30.4" rx="12.5" ry="2.6" />
      <path d="M9.5 30.4c-1.6 5 .8 9.6 5.6 11.4h13.8c4.8-1.8 7.2-6.4 5.6-11.4" />
    </svg>
  );
}

/** A laurel wreath around LBH. */
function IconLaurel() {
  const leaves = [
    [9.6, 31.5, -62],
    [6.6, 25.6, -84],
    [6.4, 19.2, -104],
    [8.8, 13.2, -126],
    [13.4, 8.4, -148],
  ];
  return (
    <svg {...ICON}>
      <path d="M17 38.5C9.6 35.6 5.4 28.8 6 21.6 6.5 15 10.4 9.4 16 6.6" />
      <path d="M27 38.5c7.4-2.9 11.6-9.7 11-16.9-.5-6.6-4.4-12.2-10-15" />
      {leaves.map(([x, y, r], i) => (
        <g key={i}>
          <ellipse cx={x} cy={y} rx="3.6" ry="1.7" transform={`rotate(${r} ${x} ${y})`} fill="#e6c780" stroke="none" />
          <ellipse cx={44 - x} cy={y} rx="3.6" ry="1.7" transform={`rotate(${-r} ${44 - x} ${y})`} fill="#e6c780" stroke="none" />
        </g>
      ))}
      <text x="22" y="26" textAnchor="middle" fontFamily={MONO} fontSize="9.5" fontWeight="600" letterSpacing="1" fill="#e6c780" stroke="none">
        LBH
      </text>
    </svg>
  );
}

/** A winners' podium with the number of sellers who split the pot on it (from config). */
function IconPodium() {
  return (
    <svg {...ICON}>
      <path d="M22 3.4l1.5 3.2 3.5.4-2.6 2.4.7 3.5L22 11.2l-3.1 1.7.7-3.5L17 7l3.5-.4z" fill="#e6c780" stroke="none" />
      <path d="M15 40V18.5h14V40M15 26.5H4.5V40M29 30.5h10.5V40M2.5 40h39" />
      <text x="22" y="33" textAnchor="middle" fontFamily={MONO} fontSize="10.5" fontWeight="600" fill="#e6c780" stroke="none">
        {KEY_CONFIG.quarterlyBonus.topN}
      </text>
    </svg>
  );
}

/** The pot's rate as creators see it, e.g. "5%". */
const potPct = potRateLabel();

/** The whole explanation: three icons, a few words each. */
export function PotSteps() {
  const steps: Array<[ReactNode, string]> = [
    [<IconBottleIn key="a" />, `${potPct} of every sale goes in the pot`],
    [<IconLaurel key="b" />, "Laurel Bath House funds it"],
    [<IconPodium key="c" />, `Top ${KEY_CONFIG.quarterlyBonus.topN} sellers split it`],
  ];
  return (
    <ol aria-label="How the pot works, in three steps" className="grid" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8, margin: 0, padding: 0, listStyle: "none" }}>
      {steps.map(([icon, words], i) => (
        <li key={i} className="flex flex-col items-center" style={{ gap: 8, padding: "12px 6px 12px", borderRadius: 16, background: "rgba(230,199,128,.07)", border: "1px solid rgba(230,199,128,.22)", textAlign: "center" }}>
          <span style={{ lineHeight: 0 }}>{icon}</span>
          <span style={{ fontSize: 13, lineHeight: "17px", fontWeight: 500, color: "#f2e8d5", textWrap: "balance" }}>{words}</span>
        </li>
      ))}
    </ol>
  );
}

/** Clock chip: the pay date and how long is left in the quarter. */
export function PotPayChip({ paysOn, daysLeft }: { paysOn: Date; daysLeft: number }) {
  return (
    <span className="flex items-center justify-center" style={{ alignSelf: "center", gap: 8, minHeight: 34, padding: "0 14px", borderRadius: 9999, background: "rgba(230,199,128,.12)", color: "#e6c780", fontSize: 13, fontWeight: 600, whiteSpace: "nowrap" }}>
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
        <circle cx="8" cy="8" r="6.4" />
        <path d="M8 4.4V8l2.4 1.6" />
      </svg>
      <span>
        Pays {keyDay(paysOn)}
        <span style={{ color: "#cfc5b4", fontWeight: 500 }}> · {plural(daysLeft, "day")} left</span>
      </span>
    </span>
  );
}

/* ------------------------------------------------------------- your status */

function Badge({ children, gold }: { children: ReactNode; gold?: boolean }) {
  return (
    <span className={gold ? "k-gold flex items-center justify-center" : "flex items-center justify-center"} style={{ flexShrink: 0, width: 44, height: 44, borderRadius: 9999, ...(gold ? { color: "#1a1206" } : { background: "#1f1b16", border: "1px solid #4a4037", color: "#e6c780" }) }}>
      {children}
    </span>
  );
}

const lockIcon = (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
    <rect x="4" y="9" width="12" height="8.5" rx="2" />
    <path d="M6.8 9V6.6a3.2 3.2 0 0 1 6.4 0V9M10 12.4v2" />
  </svg>
);
const checkIcon = (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4.5 10.4 8.4 14l7.1-8" />
  </svg>
);

/**
 * The viewer's own place in the pot, as one card:
 *  locked  → "Sell 1 bottle to get in"
 *  chasing → "No. 18" + bottles to the top group
 *  in      → "You're in" + their estimated share in dollars
 */
export function PotStatus({ standing }: { standing: PotStanding }) {
  const topN = KEY_CONFIG.quarterlyBonus.topN;
  const card = { gap: 12, padding: "12px 14px", borderRadius: 18, background: "#0b0a09", border: "1px solid #c39a4c", boxShadow: "0 0 18px rgba(255,212,130,.28)", color: "#f2e8d5" } as const;
  const title = { fontSize: 17, lineHeight: "22px", fontWeight: 600, textWrap: "balance" } as const;
  const sub = { fontSize: 13, lineHeight: "18px", color: "#cfc5b4", textWrap: "balance" } as const;

  if (standing.state === "locked") {
    return (
      <section aria-label="Your place in the pot" className="flex items-center" style={{ ...card, borderColor: "#4a4037", boxShadow: "none" }}>
        <Badge>{lockIcon}</Badge>
        <div className="flex flex-1 flex-col" style={{ gap: 1, minWidth: 0 }}>
          <span style={title}>Sell {plural(standing.bottlesToGetIn, "bottle")} to get in</span>
          <span style={sub}>{standing.topFull ? `Then ${Math.max(1, standing.bottlesToTop - standing.bottlesToGetIn).toLocaleString("en-US")} more to reach the top ${topN}.` : "You're not in the pot yet."}</span>
        </div>
      </section>
    );
  }
  if (standing.state === "chasing") {
    return (
      <section aria-label="Your place in the pot" className="flex items-center" style={card}>
        <span className="k-ser k-goldt" style={{ flexShrink: 0, fontSize: 34, lineHeight: "40px", whiteSpace: "nowrap" }}>
          No. {standing.rank}
        </span>
        <div className="flex flex-1 flex-col" style={{ gap: 1, minWidth: 0 }}>
          <span style={title}>{plural(standing.bottlesToTop, "bottle")} to reach the top {topN}</span>
          <span style={sub}>The top {topN} split the pot.</span>
        </div>
      </section>
    );
  }
  return (
    <section aria-label="Your place in the pot" className="flex items-center" style={card}>
      <Badge gold>{checkIcon}</Badge>
      <div className="flex flex-1 flex-col" style={{ gap: 1, minWidth: 0 }}>
        <span style={title}>You&apos;re in · No. {standing.rank}</span>
        <span style={sub}>Your share right now</span>
      </div>
      <div className="flex flex-col items-end" style={{ flexShrink: 0, gap: 0 }}>
        <span className="k-ser k-goldt" style={{ fontSize: 34, lineHeight: "36px", whiteSpace: "nowrap" }}>
          {formatMoney(standing.estimateCents)}
        </span>
        <span className="k-cap" style={{ color: "#cfc5b4", letterSpacing: ".14em" }}>
          Estimate
        </span>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- disclosure */

/** The extra detail, behind one tap. Native <details>, so it works with a keyboard and a screen reader. */
export function HowPotWorks({ paysOn, lastDay }: { paysOn: Date; lastDay: string }) {
  const c = KEY_CONFIG.quarterlyBonus;
  const points = [
    `${potSaleLine()} It is on top of what you earn on your own sales. Nothing comes out of your commission.`,
    `The quarter ends ${keyDay(startOfKeyDay(lastDay))} at midnight Pacific. Then the top ${c.topN} sellers split the pot. The more ${KEY_CONFIG.terms.metric} you have, the bigger your share.`,
    `You need at least ${plural(c.minBottlesToShare, "bottle")} sold this quarter to be in.`,
    `It pays ${keyDay(paysOn)}, after Laurel Bath House signs off.`,
    "Your share is an estimate until then. Refunds and new sales can change it.",
  ];
  return (
    <details className="pot-how" style={{ borderRadius: 16, border: "1px solid #3a342d", background: "rgba(11,10,9,.6)", color: "#f2e8d5" }}>
      <style>{`.pot-how[open] .pot-chev{transform:rotate(180deg)}.pot-how .pot-chev{transition:transform .15s ease}@media (prefers-reduced-motion:reduce){.pot-how .pot-chev{transition:none}}`}</style>
      <summary style={{ borderRadius: 16 }}>
        {/* the flex row is inside the summary: older Safari mislays a summary that is itself a flex box */}
        <span className="flex items-center justify-between" style={{ minHeight: 48, padding: "0 16px", fontSize: 15, fontWeight: 600, color: "#e6c780" }}>
          How the pot works
          <svg className="pot-chev" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3.5 6 8 10.5 12.5 6" />
          </svg>
        </span>
      </summary>
      <ul className="flex flex-col" style={{ margin: 0, padding: "2px 16px 16px", listStyle: "none", gap: 10 }}>
        {points.map((p) => (
          <li key={p} className="flex" style={{ gap: 10, fontSize: 14, lineHeight: "20px" }}>
            <span aria-hidden="true" className="k-gold" style={{ flexShrink: 0, width: 6, height: 6, marginTop: 7, borderRadius: 9999 }} />
            <span>{p}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
