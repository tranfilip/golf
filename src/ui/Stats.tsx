"use client";

import { useEffect, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatToPar } from "@/game/rules";
import { useText } from "@/i18n";
import { useAccount } from "@/lib/account/state";
import { titleOf } from "@/lib/courses";
import { loadPlayed, type Played } from "@/lib/played";
import { mean, RESULTS, statsOf, type Point, type Share, type Stats as All } from "@/lib/stats";
import { courses } from "./Courses";

/** Rounds in the chart, and in the list below it. */
const ROUNDS = 20;
const MONTH = 30 * 86_400_000;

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

/** Size of the drawing. The page stretches it to its own width, lines keep their thickness. */
const HIGH = 100;
/** The score to par of the last rounds. One line, with the par as the ground it stands on. */
function Trend({ trend }: { trend: Point[] }) {
  const { t } = useText();
  const n = useNumbers();
  const nameOf = useCourseName();
  const points = trend.slice(-ROUNDS);
  const [picked, setPicked] = useState(points.length - 1);
  if (points.length < 2) return <section className="part"><h3>{t("stats.trend")}</h3><p className="note">{t("stats.trendLater")}</p></section>;
  const at = Math.min(picked, points.length - 1);
  const all = points.map((p) => p.toPar);
  const [low, high] = [Math.min(0, ...all), Math.max(0, ...all)];
  const span = Math.max(1, high - low);
  const x = (i: number) => (i / (points.length - 1)) * 100;
  const y = (d: number) => ((high - d) / span) * HIGH;
  const pick = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setPicked(Math.round(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * (points.length - 1)));
  };
  const walk = (e: KeyboardEvent) => {
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: points.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setPicked(Math.min(points.length - 1, Math.max(0, to)));
  };
  const now = points[at];
  const said = `${nameOf(now.courseId)}, ${n.date(now.at)}, ${now.strokes} (${formatToPar(now.toPar)})`;
  const marks = [...new Set([high, 0, low])];
  return (
    <section className="part">
      <h3>{t("stats.trend")}</h3>
      <p className="note">{t("stats.trendNote", { n: points.length })}</p>
      <div className="trend">
        <div className="trend-scale" aria-hidden="true">
          {/* A mark right next to the par would only be in its way. */}
          {marks.filter((d) => !d || Math.abs(d) / span > 0.12).map((d) => <span key={d} style={{ top: `${y(d)}%` }}>{d ? formatToPar(d) : t("stats.par")}</span>)}
        </div>
        <div
          className="trend-plot" role="slider" tabIndex={0} aria-label={t("stats.trend")} aria-valuemin={1} aria-valuemax={points.length} aria-valuenow={at + 1} aria-valuetext={said}
          onPointerDown={pick} onPointerMove={pick} onKeyDown={walk}
        >
          <svg viewBox={`0 0 100 ${HIGH}`} preserveAspectRatio="none" aria-hidden="true">
            {marks.map((d) => <path key={d} className={d ? "grid" : "grid par"} d={`M0 ${y(d)}H100`} />)}
            <path className="here" d={`M${x(at)} 0V${HIGH}`} />
            <path className="line" d={points.map((p, i) => `${i ? "L" : "M"}${x(i)} ${y(p.toPar)}`).join("")} />
          </svg>
          {points.map((p, i) => <i key={p.id} className={i === at ? "now" : undefined} style={{ left: `${x(i)}%`, top: `${y(p.toPar)}%` }} />)}
        </div>
      </div>
      <p className="trend-said">
        <span>{nameOf(now.courseId)}<small>{n.date(now.at)}</small></span>
        <strong>{now.strokes}<small>{formatToPar(now.toPar)}</small></strong>
      </p>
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

function Clubs({ s }: { s: All }) {
  const { t } = useText();
  const n = useNumbers();
  const all = s.clubs.reduce((sum, c) => sum + c.used, 0);
  const most = Math.max(...s.clubs.map((c) => c.used));
  if (!all) return null;
  return (
    <section className="part">
      <h3>{t("stats.clubs")}</h3>
      <table className="bars">
        <thead><tr><th scope="col">{t("stats.club")}</th><th scope="col" colSpan={2}>{t("stats.used")}</th><th scope="col">{t("stats.length")}</th></tr></thead>
        <tbody>
          {s.clubs.map((c) => (
            <tr key={c.club}>
              <th scope="row">{t(`club.${c.club}`)}</th>
              <td className="track"><span style={{ width: `${(c.used / most) * 100}%` }} /></td>
              <td className="soft">{n.share({ n: c.used, of: all })}</td>
              <td>{n.length(mean(c.length))}</td>
            </tr>
          ))}
        </tbody>
      </table>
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
  const [month, setMonth] = useState(false);
  const s = useMemo(() => played && statsOf(played, { courseId, since: month ? Date.now() - MONTH : 0 }), [played, courseId, month]);
  const known = useMemo(() => [...new Set(played?.map((r) => r.courseId))].map((id) => [id, nameOf(id)]).sort((a, b) => a[1].localeCompare(b[1], lang)), [played, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!played || !s) return null;
  if (!played.length) return <p>{t("stats.empty")}</p>;
  return (
    <>
      <div className="stats-filter">
        <select value={courseId ?? ""} onChange={(e) => setCourse(e.target.value || null)} aria-label={t("stats.course")}>
          <option value="">{t("stats.allCourses")}</option>
          {known.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <div className="choice-row" role="group" aria-label={t("stats.period")}>
          <button type="button" aria-pressed={!month} onClick={() => setMonth(false)}>{t("stats.always")}</button>
          <button type="button" aria-pressed={month} onClick={() => setMonth(true)}>{t("stats.month")}</button>
        </div>
      </div>
      {!s.holes ? <p>{t("stats.emptyHere")}</p> : (
        <>
          <dl className="tiles" aria-label={t("stats.overview")}>
            {/* Strokes can be compared only on one and the same course. */}
            <Tile name={t("stats.best")} value={!s.best ? "–" : courseId ? s.best.strokes : formatToPar(s.best.toPar)} more={s.best ? (courseId ? formatToPar(s.best.toPar) : nameOf(s.best.courseId)) : undefined} />
            <Tile name={t("stats.mean")} value={!s.mean ? "–" : courseId ? n.one(s.mean.strokes) : n.toPar(s.mean.toPar)} more={s.mean && courseId ? n.toPar(s.mean.toPar) : undefined} />
            <Tile name={t("stats.rounds")} value={s.rounds} />
            <Tile name={t("stats.holes")} value={s.holes} />
            <Tile name={t("stats.aces")} value={s.aces} />
          </dl>
          <Trend key={`${courseId} ${month} ${s.trend.length}`} trend={s.trend} />
          <Results s={s} />
          <Game s={s} />
          <Clubs s={s} />
          {!courseId && <ByCourse s={s} />}
          <Rounds trend={s.trend} />
        </>
      )}
    </>
  );
}
