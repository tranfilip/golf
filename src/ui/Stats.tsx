"use client";

import { useEffect, useMemo, useState } from "react";
import { formatToPar } from "@/game/rules";
import { useText } from "@/i18n";
import { useAccount } from "@/lib/account/state";
import { titleOf } from "@/lib/courses";
import { loadPlayed, type Played } from "@/lib/played";
import { mean, RESULTS, statsOf, type Point, type Share, type Stats as All } from "@/lib/stats";
import { courses } from "./Courses";

/** Rounds in the list. */
const ROUNDS = 20;

/** Numbers as the player reads them. A dash stands for what nobody knows yet. */
function useNumbers() {
  const { lang, t, distance } = useText();
  return useMemo(() => {
    const one = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
    const date = new Intl.DateTimeFormat(lang, { day: "numeric", month: "numeric", year: "numeric" });
    return {
      date: (at: number) => date.format(at),
      one: (n: number | null) => (n === null ? "–" : one.format(n)),
      toPar: (d: number) => {
        const near = Math.round(d * 10) / 10;
        return near % 1 ? `${near > 0 ? "+" : "−"}${one.format(Math.abs(near))}` : formatToPar(near + 0);
      },
      share: ({ n, of }: Share) => (of ? t("percent", { n: Math.round((n / of) * 100) }) : "–"),
      /** A few lost balls among a thousand are not none at all. */
      fine: ({ n, of }: Share) => (of ? t("percent", { n: one.format((n / of) * 100) }) : "–"),
      length: (metres: number | null) => (metres ? distance(metres) : "–"),
    };
  }, [lang, t, distance]);
}
function useCourseName() {
  const { lang } = useText();
  return (id: string) => {
    const course = courses.find((c) => c.id === id);
    return course ? titleOf(course, lang) : id;
  };
}

function Tile({ name, value, more }: { name: string; value: string | number; more?: string }) {
  return <div className="tile"><dt>{name}</dt><dd>{value}{more && <small>{more}</small>}</dd></div>;
}

function Results({ s }: { s: All }) {
  const { t } = useText();
  const n = useNumbers();
  const most = Math.max(...RESULTS.map((r) => s.results[r]));
  return (
    <section className="part">
      <h3>{t("stats.results")}</h3>
      <table className="bars">
        <tbody>
          {RESULTS.map((r) => (
            <tr key={r}>
              <th scope="row">{t(`stats.${r}`)}</th>
              <td className="track"><span style={{ width: `${(s.results[r] / most) * 100}%` }} /></td>
              <td>{s.results[r]}</td>
              <td className="soft">{n.share({ n: s.results[r], of: s.holes })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Game({ s }: { s: All }) {
  const { t } = useText();
  const n = useNumbers();
  return (
    <section className="part">
      <h3>{t("stats.game")}</h3>
      <dl className="tiles small">
        {([3, 4, 5] as const).map((par) => <Tile key={par} name={t("stats.onPar", { n: par })} value={n.one(mean(s.byPar[par]))} />)}
        <Tile name={t("stats.fairways")} value={n.share(s.fairways)} />
        <Tile name={t("stats.greens")} value={n.share(s.greens)} />
        <Tile name={t("stats.putts")} value={n.one(mean(s.putts))} />
        <Tile name={t("stats.drive")} value={n.length(s.drive)} />
        <Tile name={t("stats.putt")} value={n.length(s.putt)} />
        <Tile name={t("stats.water")} value={n.fine(s.water)} />
        <Tile name={t("stats.out")} value={n.fine(s.out)} />
      </dl>
      {s.logged < s.holes && <p className="note">{t("stats.gameNote", { n: s.logged, total: s.holes })}</p>}
    </section>
  );
}

function ByCourse({ s }: { s: All }) {
  const { t } = useText();
  const n = useNumbers();
  const nameOf = useCourseName();
  if (!s.courses.length) return null;
  return (
    <section className="part">
      <h3>{t("stats.byCourse")}</h3>
      <table className="by-course">
        <thead><tr><th scope="col">{t("stats.course")}</th><th scope="col">{t("stats.roundsShort")}</th><th scope="col">{t("stats.bestShort")}</th><th scope="col">{t("stats.meanShort")}</th></tr></thead>
        <tbody>
          {s.courses.map((c) => (
            <tr key={c.courseId}>
              <th scope="row">{nameOf(c.courseId)}</th>
              <td>{c.rounds}</td>
              <td>{c.best.strokes}<small>{formatToPar(c.best.toPar)}</small></td>
              <td>{n.one(c.mean.strokes)}<small>{n.toPar(c.mean.toPar)}</small></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Rounds({ trend }: { trend: Point[] }) {
  const { t } = useText();
  const n = useNumbers();
  const nameOf = useCourseName();
  return (
    <section className="part">
      <h3>{t("account.played")}</h3>
      {trend.length ? (
        <ul className="played">
          {trend.slice(-ROUNDS).reverse().map((r) => (
            <li key={r.id}>
              <span>{nameOf(r.courseId)}<small>{n.date(r.at)}</small></span>
              <strong>{r.strokes}<small>{formatToPar(r.toPar)}</small></strong>
            </li>
          ))}
        </ul>
      ) : <p className="note">{t("account.nothing")}</p>}
    </section>
  );
}

/** All that the rounds on this device say about the player. */
export function Stats() {
  const { t, lang } = useText();
  const n = useNumbers();
  const nameOf = useCourseName();
  const at = useAccount((s) => s.at);
  const [played, setPlayed] = useState<Played[] | null>(null);
  useEffect(() => setPlayed(loadPlayed()), [at]);
  const [courseId, setCourse] = useState<string | null>(null);
  const s = useMemo(() => played && statsOf(played, courseId), [played, courseId]);
  const known = useMemo(() => [...new Set(played?.map((r) => r.courseId))].map((id) => [id, nameOf(id)]).sort((a, b) => a[1].localeCompare(b[1], lang)), [played, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!played || !s) return null;
  if (!played.length) return <p>{t("stats.empty")}</p>;
  return (
    <>
      <select className="stats-course" value={courseId ?? ""} onChange={(e) => setCourse(e.target.value || null)} aria-label={t("stats.course")}>
        <option value="">{t("stats.allCourses")}</option>
        {known.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <dl className="tiles" aria-label={t("stats.overview")}>
        {/* Strokes can be compared only on one and the same course. */}
        <Tile name={t("stats.best")} value={!s.best ? "–" : courseId ? s.best.strokes : formatToPar(s.best.toPar)} more={s.best ? (courseId ? formatToPar(s.best.toPar) : nameOf(s.best.courseId)) : undefined} />
        <Tile name={t("stats.mean")} value={!s.mean ? "–" : courseId ? n.one(s.mean.strokes) : n.toPar(s.mean.toPar)} more={s.mean && courseId ? n.toPar(s.mean.toPar) : undefined} />
        <Tile name={t("stats.rounds")} value={s.rounds} />
        <Tile name={t("stats.holes")} value={s.holes} />
        <Tile name={t("stats.aces")} value={s.aces} />
      </dl>
      <Results s={s} />
      <Game s={s} />
      {!courseId && <ByCourse s={s} />}
      <Rounds trend={s.trend} />
    </>
  );
}
