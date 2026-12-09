import "./path.css";
import Link from "next/link";
import { Chk } from "./key-ui";
import { IconBottle, IconChevron, IconGift, IconVideo, LockGauge } from "./key-icons";
import { KEY_CONFIG } from "@/lib/key/config";
import { boxCount, pathFigures, type PathState } from "@/lib/key/path";
import { getPath } from "@/lib/key/service";

/**
 * Home: "Your path" in one compact strip. Three small icons in a row: the
 * scent (a check once it is on its way), the lock that fills ("2 of 5"), and
 * the Ulta video; just the last two for a member the free scent is not
 * offered to. A tap opens /key/path, where the same stops are shown in full.
 * When the lock opens the strip turns gold and offers the claim right there;
 * once every stop is behind them it shrinks to one quiet line.
 *
 * It loads its own numbers, so Home only has to render <PathStrip member={member} />.
 */
export async function PathStrip({ member }: { member: Parameters<typeof getPath>[0] }) {
  return <PathStripView state={await getPath(member)} />;
}

export function PathStripView({ state }: { state: PathState }) {
  const f = pathFigures();
  const { scent, box } = state;
  const scentLocked = scent.state === "vip_locked";
  const scentDone = scent.state !== "pick" && !scentLocked;
  const boxMine = box.state === "on_its_way" || box.state === "sent";
  const chevron = <IconChevron label="Open" quiet size={18} tone="current" style={{ transform: "rotate(-90deg)" }} />;

  if (state.allDone) {
    return (
      <section id="h-path" aria-label="Your path" className="p-strip is-done">
        <Link href="/key/path" className="p-strip-go">
          <span className="k-cap k-cap-b" style={{ color: "#8a6420" }}>
            Your path
          </span>
          <span className="flex items-center" style={{ gap: 4 }} role="img" aria-label={state.stops === 3 ? "All three done" : "Both done"}>
            <Chk />
            <Chk />
            {state.stops === 3 && <Chk />}
          </span>
          <span style={{ flex: 1, fontSize: 13, color: "#4f4840" }}>All done</span>
          <span style={{ color: "#8a6420", lineHeight: 0 }}>{chevron}</span>
        </Link>
      </section>
    );
  }

  return (
    <section id="h-path" aria-label="Your path" className={`p-strip ${box.state === "claim" ? "is-claim" : ""}`}>
      <Link href="/key/path" className="p-strip-go">
        <span className="p-strip-head">
          <span className="k-cap k-cap-b">Your path</span>
          {chevron}
        </span>
        <span className={`p-cells ${state.stops === 2 ? "is-two" : ""}`}>
          {state.stops === 3 && <span aria-hidden="true" className={`p-rail ${scentDone ? "is-done" : ""}`} />}
          <span aria-hidden="true" className={`p-rail ${boxMine ? "is-done" : ""}`} />
          {scent.state !== "none" && (
            <span className="p-cell">
              <span className="p-orb">
                {scentLocked ? <LockGauge progress={0} label={KEY_CONFIG.vip.locked} size={24} tone="gold" id="h-path-scent-lock" /> : <IconBottle label="Your scent" quiet size={22} />}
                {scentDone && <Chk label="Done" />}
              </span>
              <span className="p-cell-val">{scent.state === "on_its_way" || scent.state === "sent" ? scent.scent : scentLocked ? "Free scent" : "Pick scent"}</span>
              <span className="k-cap p-cell-cap">{scentDone ? (scent.state === "sent" ? "Sent" : "On its way") : scentLocked ? "First sale unlocks" : "We send it"}</span>
            </span>
          )}
          <span className="p-cell">
            {boxMine ? (
              <span className="p-orb">
                <IconGift label={KEY_CONFIG.path.vipBoxName} quiet size={22} />
                <Chk label="Done" />
              </span>
            ) : box.state === "claim" ? (
              <span className="p-orb is-gold">
                <IconGift label={KEY_CONFIG.path.vipBoxName} quiet size={22} tone="current" />
              </span>
            ) : (
              <span className="p-orb">
                <LockGauge progress={box.progress} label="Locked" size={24} tone="gold" id="h-path-lock" />
              </span>
            )}
            <span className="p-cell-val">{boxMine ? "VIP box" : box.state === "claim" ? "Unlocked" : boxCount(box)}</span>
            <span className="k-cap p-cell-cap">{boxMine ? (box.state === "sent" ? "Sent" : "On its way") : box.state === "claim" ? "VIP Ulta box" : "To your VIP box"}</span>
          </span>
          <span className="p-cell">
            <span className="p-orb">
              <IconVideo label="Film inside Ulta" quiet size={22} />
              {state.videoDone && <Chk label="Done" />}
            </span>
            <span className="p-cell-val">{state.video === "open" ? `${f.videoBonus} video` : "Ulta video"}</span>
            <span className="k-cap p-cell-cap">{state.video === "approved" ? "Approved" : state.video === "in_review" ? "In review" : "Approved videos only"}</span>
          </span>
        </span>
      </Link>
      {state.vipLocked && (
        <p className="p-strip-lock" style={{ margin: "8px 2px 0", fontSize: 13, lineHeight: "18px", color: "#4f4840" }}>
          <b style={{ color: "#8a6420" }}>{KEY_CONFIG.vip.locked}.</b> Free scent and VIP box open when you join the {KEY_CONFIG.vip.badge}.
        </p>
      )}
      {box.state === "claim" && (
        <Link href="/key/path?claim=1#p-box" className="k-pill k-gold k-pill-gold k-plain">
          Claim your VIP box
        </Link>
      )}
    </section>
  );
}
