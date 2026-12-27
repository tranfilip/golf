"use client";

import Image from "next/image";
import Link from "next/link";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import index from "@/game/course/index.json";
import type { CourseSummary } from "@/game/course/types";
import { formatToPar, type Round } from "@/game/rules";
import { useText } from "@/i18n";
import { pathOf } from "@/lib/address";
import { countriesOf, countryName, findCourses, NO_FILTER, placeName, regionsOf, seriesOf, titleOf, whereOf, type Filter } from "@/lib/courses";
import { calm } from "@/lib/motion";
import { isStarted, type Best } from "@/lib/storage";
import { Icon } from "./Icon";
import { useStrip } from "./useStrip";

export const courses = index as CourseSummary[];

export type Saved = { best: Record<string, Best>; rounds: Record<string, Round | null>; last: string | null };

const NOWHERE = { country: null, region: null, series: null };

/** A card counts as picked once it has been the first on the left for this long, in milliseconds. Whoever only passes by loads nothing. */
const SETTLE = 350;
/** A mouse wheel moves the strip by one card for each notch: pixels it has to turn by and the shortest time between two cards. */
const NOTCH = 30;
const NEXT_NOTCH = 150;
/** Milliseconds after a movement to the side in which the wheel does not turn up or down. */
const SIDEWAYS = 150;

type CardProps = { course: CourseSummary; best?: Best; round?: Round | null; active: boolean; near: boolean; onPick(id: string): void };

/** Any card can be picked, only the picked one can be played. */
const CourseCard = memo(function CourseCard({ course, best, round, active, near, onPick }: CardProps) {
  const { t, count, lang } = useText();
  const going = isStarted(round ?? null);
  const done = round?.scores.length ?? 0;
  const action = t(going ? "home.continue" : "home.play");
  const title = titleOf(course, lang);
  // Once there the button stays, if only out of sight. A phone would lose the finger that has begun to swipe on it.
  const [button, setButton] = useState(active);
  if (active && !button) setButton(true);
  return (
    <li className="course" data-active={active || undefined}>
      <button type="button" className="course-pick" aria-current={active || undefined} aria-label={t("home.select", { name: title })} onClick={() => onPick(course.id)} />
      <div className="course-img">
        <Image src={`/img/${course.id}.webp`} alt="" fill sizes="380px" loading={near ? "eager" : "lazy"} draggable={false} />
        {course.series && <p className="course-badge">{t("home.badge")}</p>}
        {going && (
          <div className="course-going">
            <p>{t("home.resume", { n: done + 1 })}</p>
            <progress className="bar" value={done} max={course.holes} aria-label={t("home.progress", { n: done + 1, total: course.holes })} />
          </div>
        )}
      </div>
      <div className="course-body">
        <h3>{title}</h3>
        <div className="course-meta">
          <p>{whereOf(course, lang)}</p>
          <p>
            <span>{count("holes", course.holes)}</span>
            <span>{t("home.par", { n: course.par })}</span>
          </p>
        </div>
        <div className="course-foot">
          <p className="course-best">
            <span>{t(best ? "home.best" : "home.noBest")}</span>
            {best && (
              <strong>
                {best.strokes} <small>{formatToPar(best.strokes - course.par)}</small>
              </strong>
            )}
          </p>
          {button && <Link className="btn" style={active ? undefined : { display: "none" }} href={pathOf(lang, course.id)} aria-label={`${action}: ${title}`}>{action}</Link>}
        </div>
      </div>
    </li>
  );
});

/** A round button with a magnifying glass that opens into a field. */
function Search({ filter, onChange }: { filter: Filter; onChange(query: string): void }) {
  const { t, lang } = useText();
  const [open, setOpen] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const show = open || filter.query !== "";
  const place = filter.series ? t(`home.${filter.series}`) : (filter.region && placeName(filter.region, lang)) ?? (filter.country && countryName(filter.country, lang));
  const hint = place ? t("home.searchIn", { place }) : t("home.search");
  const close = () => {
    onChange("");
    setOpen(false);
  };
  if (!show)
    return (
      <button
        type="button" className="icon-btn" aria-label={t("home.searchOpen")}
        onClick={() => {
          // Phones open the keyboard only for a field that gets the focus right here.
          flushSync(() => setOpen(true));
          field.current?.focus();
        }}
      >
        <Icon name="search" />
      </button>
    );
  return (
    <form
      ref={form} className="search" role="search"
      onSubmit={(e) => {
        e.preventDefault();
        field.current?.blur();
      }}
      onBlur={(e) => !filter.query && !form.current?.contains(e.relatedTarget) && setOpen(false)}
    >
      <Icon name="search" size={22} />
      <input
        ref={field} type="search" value={filter.query} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => e.key === "Escape" && close()}
        enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder={hint} aria-label={t("home.searchOpen")}
      />
      <button type="button" onClick={close} aria-label={t("home.clear")}>
        <Icon name="close" size={20} />
      </button>
    </form>
  );
}

/** The series and the countries first, and once one of these is chosen, its regions, unless there is only one. All lists are read from the courses. */
function Pills({ filter, onChange }: { filter: Filter; onChange(place: Pick<Filter, "country" | "region" | "series">): void }) {
  const { t, lang } = useText();
  const { country, region, series } = filter;
  const all = useMemo(() => seriesOf(courses), []);
  const countries = useMemo(() => countriesOf(courses), []);
  const regions = useMemo(() => {
    const all = country ? regionsOf(courses, country) : [];
    return all.length > 1 ? all : [];
  }, [country]);
  return (
    <div className="pills" role="group" aria-label={t("home.filter")}>
      {!country && all.filter((s) => !series || s === series).map((s) => (
        <button key={s} type="button" className="pill" aria-pressed={s === series} onClick={() => onChange({ ...NOWHERE, series: series ? null : s })}>
          {t(`home.${s}`)}
          {series && <Icon name="close" size={15} />}
        </button>
      ))}
      {!series && countries.filter((c) => !country || c === country).map((c) => (
        <button key={c} type="button" className="pill" aria-pressed={c === country} onClick={() => onChange({ ...NOWHERE, country: country ? null : c })}>
          {countryName(c, lang)}
          {country && <Icon name="close" size={15} />}
        </button>
      ))}
      {regions.map((r) => (
        <button key={r} type="button" className="pill" aria-pressed={r === region} onClick={() => onChange({ ...NOWHERE, country, region: r === region ? null : r })}>
          {placeName(r, lang)}
        </button>
      ))}
    </div>
  );
}

/**
 * Strip of cards like the choice of a level. It is moved by a finger, by the wheel and by arrows and always stops with a card at the left edge.
 * At its end the last cards stay where they are and only the choice moves on, so that no gap opens on the right.
 * @param asleep a panel lies over the page, so keys and the wheel belong to it
 * @param onPick called when the player has stayed with a course, not for the one that the page begins with
 */
export function Courses({ saved, asleep, onPick }: { saved: Saved; asleep: boolean; onPick(id: string): void }) {
  const { t } = useText();
  const [filter, setFilter] = useState(NO_FILTER);
  const list = useMemo(() => findCourses(courses, filter), [filter]);
  const [wanted, setWanted] = useState<string | null>(null);
  // A course that the filter has taken away comes back with the filter gone.
  const at = Math.max(0, list.findIndex((c) => c.id === (wanted ?? saved.last)));
  const active = list[at]?.id;
  const cards = useRef<HTMLUListElement>(null);
  const touched = useRef(false);
  const refocus = useRef(false);

  const strip = useStrip(cards, (place, stops) => {
    const off = stops.map((stop) => Math.abs(place - stop));
    const nearest = Math.min(...off);
    // Of the cards that share the end of the strip, the picked one stays picked.
    if (off[at] === nearest) return;
    const now = list[off.indexOf(nearest)];
    if (!now || now.id === active) return;
    touched.current = true;
    setWanted(now.id);
  });
  const go = (n: number) => {
    const course = list[n];
    if (!course) return;
    touched.current = true;
    if (n === at && strip.current.goal === null) onPick(course.id);
    setWanted(course.id);
    strip.current.show(n, !calm());
  };
  const move = (by: number, focus = false) => {
    const n = Math.min(list.length - 1, Math.max(0, (strip.current.goal ?? at) + by));
    if (n === at) return;
    refocus.current = focus;
    go(n);
  };
  const change = (patch: Partial<Filter>) => {
    touched.current = true;
    setFilter((f) => ({ ...f, ...patch }));
  };
  /** Another place begins with its first course. */
  const changePlace = (patch: Partial<Filter>) => {
    change(patch);
    setWanted(findCourses(courses, { ...filter, ...patch })[0]?.id ?? null);
  };

  const latest = useRef({ go, move, at, list });
  useLayoutEffect(() => {
    latest.current = { go, move, at, list };
  });
  // Another list, another start or another size of the window: the same card is at the left edge again, without any running.
  useLayoutEffect(() => {
    strip.current.show(latest.current.at, false);
  }, [strip, list, saved.last]);
  useEffect(() => {
    const watch = new ResizeObserver(() => strip.current.show(latest.current.at, false));
    if (cards.current) watch.observe(cards.current.parentElement!);
    return () => watch.disconnect();
  }, [strip]);

  useEffect(() => {
    if (refocus.current) cards.current?.querySelector<HTMLElement>("[data-active] .btn")?.focus({ preventScroll: true });
    refocus.current = false;
    if (!touched.current || !active) return;
    const later = setTimeout(() => onPick(active), SETTLE);
    return () => clearTimeout(later);
  }, [active, onPick]);

  const wheel = useRef({ sum: 0, last: 0, free: 0, aside: 0 });
  useEffect(() => {
    if (asleep) return;
    const turn = (e: WheelEvent) => {
      if (e.ctrlKey || !(e.target instanceof Element)) return;
      // Always, or Safari takes two fingers to the side for a turn to the page before.
      e.preventDefault();
      const w = wheel.current;
      const line = e.deltaMode ? 33 : 1;
      let aside = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (cards.current?.parentElement!.contains(e.target)) {
        // A swipe to the side stays one, even if the fingers go up or down a little on the way.
        if (aside) w.aside = e.timeStamp;
        else aside = e.timeStamp - w.aside < SIDEWAYS;
        if (aside) return strip.current.swipe(e.deltaX * line, e.timeStamp);
      }
      const by = (aside ? e.deltaX : e.deltaY) * line;
      const pills = e.target.closest(".pills");
      if (pills && pills.scrollWidth > pills.clientWidth + 1) return void (pills.scrollLeft += by);
      if (e.timeStamp - w.last > 300 || by * w.sum < 0) w.sum = 0;
      w.last = e.timeStamp;
      if (e.timeStamp < w.free) return;
      w.sum += by;
      if (Math.abs(w.sum) < NOTCH) return;
      latest.current.move(Math.sign(w.sum));
      w.sum = 0;
      w.free = e.timeStamp + NEXT_NOTCH;
    };
    const key = (e: KeyboardEvent) => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!by || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.target instanceof HTMLInputElement) return;
      e.preventDefault();
      latest.current.move(by, true);
    };
    window.addEventListener("wheel", turn, { passive: false });
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("wheel", turn);
      window.removeEventListener("keydown", key);
    };
  }, [asleep]);

  const pick = useCallback((id: string) => latest.current.go(latest.current.list.findIndex((c) => c.id === id)), []);

  return (
    <section className="courses" aria-label={t("home.pick")}>
      <div className="filters">
        <Search filter={filter} onChange={(query) => change({ query })} />
        <Pills filter={filter} onChange={changePlace} />
        <div className="steps">
          <button type="button" className="icon-btn" disabled={at === 0} onClick={() => move(-1)} aria-label={t("home.previous")}>
            <Icon name="back" />
          </button>
          <button type="button" className="icon-btn" disabled={at >= list.length - 1} onClick={() => move(1)} aria-label={t("home.next")}>
            <Icon name="next" />
          </button>
        </div>
      </div>
      <div className="strip" hidden={!list.length}>
        <ul ref={cards}>
          {list.map((c, i) => (
            <CourseCard key={c.id} course={c} best={saved.best[c.id]} round={saved.rounds[c.id]} active={c.id === active} near={Math.abs(i - at) < 3} onPick={pick} />
          ))}
        </ul>
      </div>
      <div className="nothing" role="status">
        {!list.length && (
          <>
            <p>{t("home.nothing")}</p>
            <button type="button" className="btn" onClick={() => changePlace(NO_FILTER)}>{t("home.all")}</button>
          </>
        )}
      </div>
    </section>
  );
}
