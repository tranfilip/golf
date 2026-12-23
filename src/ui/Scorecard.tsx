"use client";

import { formatToPar, toPar } from "@/game/rules";
import { useText } from "@/i18n";

type Row = { n: number; par: number; length: number };

/** Classic card marks: a circle for each stroke under par, a square for each one over. */
function Mark({ strokes, par }: { strokes: number; par: number }) {
  const d = strokes - par;
  const look = d <= -2 ? "eagle" : d === -1 ? "birdie" : d === 0 ? "even" : d === 1 ? "bogey" : "worse";
  return <span className={`mark ${look}`}>{strokes}</span>;
}

/** `brief` leaves out what the finished round shows elsewhere, so that both halves fit next to each other. */
export function Scorecard({ holes, scores, current, brief = false }: { holes: Row[]; scores: number[]; current?: number; brief?: boolean }) {
  const { t, distance } = useText();
  const halves = holes.length > 9 ? [holes.slice(0, 9), holes.slice(9)] : [holes];
  const sum = (rows: Row[], f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0);
  const played = (rows: Row[]) => rows.filter((r) => scores[r.n - 1] !== undefined);
  const strokes = (rows: Row[]) => (played(rows).length ? sum(played(rows), (r) => scores[r.n - 1]) : null);
  const total = strokes(holes);
  const diff = formatToPar(toPar(scores, holes.map((h) => h.par)));
  const single = halves.length === 1;
  return (
    <div className={brief ? "card-tables brief" : "card-tables"}>
      {halves.map((rows, i) => (
        <table key={i} className="scorecard">
          <thead>
            <tr>
              <th scope="col">{t("card.hole")}</th>
              {!brief && <th scope="col">{t("card.length")}</th>}
              <th scope="col">{t("card.par")}</th>
              <th scope="col">{t("card.score")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.n} className={current === r.n ? "current" : undefined}>
                <th scope="row">{r.n}</th>
                {!brief && <td>{distance(r.length)}</td>}
                <td>{r.par}</td>
                <td>{scores[r.n - 1] === undefined ? "" : <Mark strokes={scores[r.n - 1]} par={r.par} />}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{single ? t("card.total") : t(i === 0 ? "card.out" : "card.in")}</th>
              {!brief && <td>{distance(sum(rows, (r) => r.length))}</td>}
              <td>{sum(rows, (r) => r.par)}</td>
              <td>
                {strokes(rows) ?? ""}
                {single && !brief && total !== null && <small>{diff}</small>}
              </td>
            </tr>
          </tfoot>
        </table>
      ))}
      {!single && !brief && total !== null && (
        <p className="card-total">
          <span>{t("card.total")}</span>
          <strong>{total}</strong>
          <strong className="to-par">{diff}</strong>
        </p>
      )}
    </div>
  );
}
