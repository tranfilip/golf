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

export const courses = index as CourseSummary[];

export type Saved = { best: Record<string, Best>; rounds: Record<string, Round | null>; last: string | null };

const NOWHERE = { country: null, region: null, series: null };

/** A card counts as picked once it has been the first on the left for this long, in milliseconds. Whoever only passes by loads nothing. */
const SETTLE = 350;
/** A mouse wheel moves the strip by one card for each notch: pixels it has to turn by and the shortest time between two cards. */
const NOTCH = 30;
const NEXT_NOTCH = 150;

type CardProps = { course: CourseSummary; best?: Best; round?: Round | null; active: boolean; near: boolean; onPick(id: string): void };

/** Any card can be picked, only the picked one can be played. */
const CourseCard = memo(function CourseCard({ course, best, round, active, near, onPick }: CardProps) {
  const { t, count, lang } = useText();
  const going = isStarted(round ?? null);
  const done = round?.scores.length ?? 0;
  const action = t(going ? "home.continue" : "home.play");
  const title = titleOf(course, lang);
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
          {active && <Link className="btn" href={pathOf(lang, course.id)} aria-label={`${action}: ${title}`}>{action}</Link>}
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
  const strip = useRef<HTMLUListElement>(null);
  /** Card the strip is running to by itself. Those it passes on the way do not count. */
  const goal = useRef<number | null>(null);
  const touched = useRef(false);
  const refocus = useRef(false);

  /** How far the strip is scrolled for each card, in pixels. The last ones share the end of the strip. */
  const stops = () => {
    const el = strip.current;
    if (!el) return [];
    const cards = [...el.children] as HTMLElement[];
    const end = el.scrollWidth - el.clientWidth;
    return cards.map((card) => Math.min(end, card.offsetLeft - cards[0].offsetLeft));
  };
  const scroll = (n: number, smooth: boolean) => {
    const el = strip.current;
    const left = stops()[n];
    goal.current = null;
    if (!el || left === undefined || Math.abs(el.scrollLeft - left) < 2) return;
    if (smooth) goal.current = n;
    el.scrollTo({ left, behavior: smooth ? "smooth" : "instant" });
  };
  const go = (n: number) => {
    const course = list[n];
    if (!course) return;
    touched.current = true;
    if (n === at && goal.current === null) onPick(course.id);
    setWanted(course.id);
    scroll(n, !calm());
  };
  const move = (by: number, focus = false) => {
    const n = Math.min(list.length - 1, Math.max(0, (goal.current ?? at) + by));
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

  const latest = useRef({ go, move, scroll, at, list });
  useLayoutEffect(() => {
    latest.current = { go, move, scroll, at, list };
  });
  // Another list, another start or another size of the window: the same card is at the left edge again, without any running.
  useLayoutEffect(() => {
    latest.current.scroll(latest.current.at, false);
  }, [list, saved.last]);
  useEffect(() => {
    const watch = new ResizeObserver(() => latest.current.scroll(latest.current.at, false));
    if (strip.current) watch.observe(strip.current);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (refocus.current) strip.current?.querySelector<HTMLElement>("[data-active] .btn")?.focus({ preventScroll: true });
    refocus.current = false;
    if (!touched.current || !active) return;
    const later = setTimeout(() => onPick(active), SETTLE);
    return () => clearTimeout(later);
  }, [active, onPick]);

  const wheel = useRef({ sum: 0, last: 0, free: 0 });
  useEffect(() => {
    if (asleep) return;
    const turn = (e: WheelEvent) => {
      if (e.ctrlKey || !(e.target instanceof Element)) return;
      const aside = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      // Two fingers to the side on a touchpad move the strip by themselves.
      if (aside && strip.current?.contains(e.target)) return void (goal.current = null);
      e.preventDefault();
      const by = (aside ? e.deltaX : e.deltaY) * (e.deltaMode ? 33 : 1);
      const pills = e.target.closest(".pills");
      if (pills && pills.scrollWidth > pills.clientWidth + 1) return void (pills.scrollLeft += by);
      const w = wheel.current;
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

  const onScroll = () => {
    const el = strip.current!;
    const off = stops().map((left) => Math.abs(el.scrollLeft - left));
    if (goal.current !== null) {
      if (off[goal.current] < 2) goal.current = null;
      return;
    }
    const nearest = Math.min(...off);
    // Of the cards that share the end of the strip, the picked one stays picked.
    if (off[at] === nearest) return;
    const now = list[off.indexOf(nearest)];
    if (!now || now.id === active) return;
    touched.current = true;
    setWanted(now.id);
  };
  const letGo = () => void (goal.current = null);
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
      <ul className="strip" ref={strip} hidden={!list.length} onScroll={onScroll} onScrollEnd={letGo} onPointerDown={letGo}>
        {list.map((c, i) => (
          <CourseCard key={c.id} course={c} best={saved.best[c.id]} round={saved.rounds[c.id]} active={c.id === active} near={Math.abs(i - at) < 3} onPick={pick} />
        ))}
      </ul>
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
