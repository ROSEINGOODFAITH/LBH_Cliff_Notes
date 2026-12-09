import { findBrief, renderBrief, FIRST_BRIEF, type Brief } from "./briefs";
import { inStoreBonusLabel } from "./instore";
import { getMonthScents } from "./service";

/** A brief with this month's scents (Back Room list, else config) and the in-store video bonus filled in. Null if no brief has that slug. */
export async function loadBrief(slug: string = FIRST_BRIEF.slug): Promise<Brief | null> {
  const brief = findBrief(slug);
  if (!brief) return null;
  const scents = await getMonthScents();
  return renderBrief(brief, { scents: scents.map((s) => s.name), videoBonus: inStoreBonusLabel() });
}
