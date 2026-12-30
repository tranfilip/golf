"use client";

import { useEffect, useState } from "react";
import { useText } from "@/i18n";
import type { Params } from "@/i18n/text";
import { useAccount } from "@/lib/account/state";
import { AWARDS, awardById, TIERS, type Award, type Tally } from "@/lib/awards";
import type { Awards as Won } from "@/lib/storage";
import { takeStock } from "@/lib/trophies";
import { AwardIcon } from "./AwardIcon";
import { Icon } from "./Icon";

/** Puts the numbers into the text of an achievement, in the units of the player. */
export function useAwardText() {
  const { t, distance, wind } = useText();
  const amount = ({ unit }: Award, n: number): string => (unit === "metres" ? distance(n) : unit === "wind" ? wind(n) : String(n));
  const paramsOf = (a: Award, goal: number): Params => ({ n: goal, d: distance(goal), v: wind(goal) });
  return {
    amount,
    nameOf: (a: Award) => t(`award.${a.id}`),
    textOf: (a: Award, goal: number) => t(`award.${a.id}.text`, paramsOf(a, goal)),
  };
}

function Card({ award, tally, at }: { award: Award; tally: Tally; at: number | undefined }) {
  const { t, lang } = useText();
  const { nameOf, textOf, amount } = useAwardText();
  const [value, goal] = award.progress(tally);
  // Never rounded up to a goal that has not been reached.
  const now = Math.min(goal, Math.floor(value));
  const won = at !== undefined;
  return (
    <li className={won ? "award" : "award locked"}>
      <AwardIcon id={award.id} tier={award.tier} won={won} />
      <div>
        <h4>{nameOf(award)}</h4>
        <p>{textOf(award, goal)}</p>
        {won ? <small>{t("awards.earned", { date: new Intl.DateTimeFormat(lang, { day: "numeric", month: "numeric", year: "numeric" }).format(at) })}</small>
          : goal > 1 ? (
            <div className="award-way">
              <progress className="bar" value={now} max={goal} aria-label={nameOf(award)} />
              <small>{award.unit ? `${amount(award, now)} / ${amount(award, goal)}` : `${now}/${goal}`}</small>
            </div>
          ) : <small className="shut"><Icon name="lock" size={14} />{t("awards.locked")}</small>}
      </div>
    </li>
  );
}

/** All achievements by their tiers, those that somebody has and those that are still to come. */
export function Awards() {
  const { t } = useText();
  const at = useAccount((s) => s.at);
  const [now, setNow] = useState<{ tally: Tally; awards: Won } | null>(null);
  useEffect(() => setNow(takeStock()), [at]);
  if (!now) return null;
  const has = (id: string) => now.awards[id]?.at;
  const many = AWARDS.filter((a) => has(a.id) !== undefined).length;
  return (
    <>
      <div className="award-way all">
        <progress className="bar" value={many} max={AWARDS.length} aria-label={t("profile.awards")} />
        <strong>{t("awards.count", { n: many, total: AWARDS.length })}</strong>
      </div>
      {TIERS.map((tier) => {
        const list = AWARDS.filter((a) => a.tier === tier);
        return (
          <section key={tier} className="part">
            <h3>{t(`awards.${tier}`)} <small>{list.filter((a) => has(a.id) !== undefined).length}/{list.length}</small></h3>
            <ul className="awards">{list.map((a) => <Card key={a.id} award={a} tally={now.tally} at={has(a.id)} />)}</ul>
          </section>
        );
      })}
    </>
  );
}

/** Achievements of the round that is over, in a row. */
export function RoundAwards({ ids }: { ids: readonly string[] }) {
  const { t } = useText();
  const { nameOf } = useAwardText();
  const list = ids.flatMap((id) => awardById(id) ?? []);
  if (!list.length) return null;
  return (
    <section className="round-awards" aria-label={t("awards.round")}>
      <ul>{list.map((a) => <li key={a.id}><AwardIcon id={a.id} tier={a.tier} size={34} />{nameOf(a)}</li>)}</ul>
    </section>
  );
}
