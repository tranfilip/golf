"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import index from "@/game/course/index.json";
import type { CourseSummary } from "@/game/course/types";
import { formatToPar, type Round } from "@/game/rules";
import { useText } from "@/i18n";
import { findCourses, groupByRegion } from "@/lib/courses";
import { useSettings } from "@/lib/settings";
import { isStarted, loadBest, loadRound, type Best } from "@/lib/storage";
import { useWardrobe } from "@/lib/wardrobe";
import { hasWebGL } from "@/lib/webgl";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { Credit, Settings } from "./Settings";
import { Wardrobe } from "./Wardrobe";

const Backdrop = dynamic(() => import("@/scene/Backdrop").then((m) => m.Backdrop), { ssr: false });

const courses = index as CourseSummary[];

type Saved = { best: Record<string, Best>; rounds: Record<string, Round | null> };

/** The whole card is one link, the button in it only shows what happens. */
function CourseCard({ course, best, round }: { course: CourseSummary; best?: Best; round?: Round | null }) {
  const { t, count } = useText();
  const going = isStarted(round ?? null);
  const done = round?.scores.length ?? 0;
  const progress = t("home.progress", { n: done + 1, total: course.holes });
  const href = `/hra/${course.id}`;
  return (
    <article className="course">
      <Link className="course-link" href={href} aria-label={`${t(going ? "home.continue" : "home.play")}: ${course.name}`} />
      <div className="course-img">
        <Image src={`/img/${course.id}.webp`} alt="" fill sizes="(min-width: 600px) 400px, 34vw" />
      </div>
      <div className="course-body">
        <h3>{course.name}</h3>
        <p className="course-meta">
          <span>{course.city}</span>
          <span>{count("holes", course.holes)}</span>
          <span>{t("home.par", { n: course.par })}</span>
        </p>
        {going && (
          <p className="course-going">
            <span>{progress}</span>
            <progress className="bar" value={done} max={course.holes} aria-label={progress} />
          </p>
        )}
        <div className="course-foot">
          <p className="course-best">
            <span>{t(best ? "home.best" : going ? "home.noScore" : "home.noBest")}</span>
            {best && (
              <strong>
                {best.strokes} <small>{formatToPar(best.strokes - course.par)}</small>
              </strong>
            )}
          </p>
          <span className="btn" aria-hidden="true">{t(going ? "home.continue" : "home.play")}</span>
        </div>
      </div>
    </article>
  );
}

function CourseList({ saved }: { saved: Saved }) {
  const { t } = useText();
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const groups = useMemo(() => groupByRegion(findCourses(courses, query)), [query]);
  const search = (text: string) => {
    setQuery(text);
    // The list gets shorter, so it is shown from its beginning.
    panel.current?.scrollIntoView();
  };
  return (
    <section className="courses" aria-label={t("home.pick")} ref={panel}>
      <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); field.current?.blur(); }}>
        <Icon name="search" size={22} />
        <input
          ref={field} type="search" value={query} onChange={(e) => search(e.target.value)} enterKeyHint="search"
          autoComplete="off" autoCorrect="off" spellCheck={false} placeholder={t("home.search")} aria-label={t("home.search")}
        />
        {query && (
          <button type="button" onClick={() => { search(""); field.current?.focus(); }} aria-label={t("home.clear")}>
            <Icon name="close" size={20} />
          </button>
        )}
      </form>
      <div className="regions">
        {groups.map(({ region, courses: list }) => (
          <section key={region} className="region" aria-label={region}>
            <h2>{region}</h2>
            <div className="region-cards">
              {list.map((c) => <CourseCard key={c.id} course={c} best={saved.best[c.id]} round={saved.rounds[c.id]} />)}
            </div>
          </section>
        ))}
        <p className="nothing" role="status">{groups.length ? "" : t("home.nothing")}</p>
      </div>
    </section>
  );
}

export function Home() {
  const { t, lang } = useText();
  const init = useSettings((s) => s.init);
  const [saved, setSaved] = useState<Saved>({ best: {}, rounds: {} });
  const dress = useWardrobe((s) => s.init);
  const [settings, setSettings] = useState(false);
  const [wardrobe, setWardrobe] = useState(false);
  const [scene, setScene] = useState<"off" | "loading" | "ready">("off");
  const [covered, setCovered] = useState(false);
  const front = useRef<HTMLDivElement>(null);
  const ready = useCallback(() => setScene("ready"), []);

  useEffect(() => {
    init();
    dress();
    setSaved({ best: loadBest(), rounds: Object.fromEntries(courses.map((c) => [c.id, loadRound(c.id, c.holes)])) });
    // The page is usable at once, the scene joins in when the browser has a moment.
    if (!hasWebGL()) return;
    const later = setTimeout(() => setScene("loading"), 120);
    return () => clearTimeout(later);
  }, [init, dress]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => {
    // Nobody sees the scene while the list covers the whole phone, so it rests.
    const watch = new IntersectionObserver(([e]) => setCovered(!e.isIntersecting));
    watch.observe(front.current!);
    return () => watch.disconnect();
  }, []);

  return (
    <main className="home">
      <div className={`backdrop ${scene === "ready" ? "ready" : ""}`} aria-hidden="true">
        {scene !== "off" && (
          <div className="backdrop-scene">
            <Backdrop paused={settings || wardrobe || covered} onReady={ready} />
          </div>
        )}
      </div>
      <div className="home-front" ref={front}>
        <header className="home-head">
          <h1><Logo /></h1>
          <p>{t("app.lead")}</p>
        </header>
        <button type="button" className="icon-btn home-settings" onClick={() => setSettings(true)} aria-label={t("settings.title")}>
          <Icon name="gear" />
        </button>
        <button type="button" className="icon-btn home-wardrobe" onClick={() => setWardrobe(true)} aria-label={t("wardrobe.title")}>
          <Icon name="hanger" />
        </button>
        <Credit className="home-credit" />
      </div>
      <CourseList saved={saved} />
      {settings && <Settings onClose={() => setSettings(false)} />}
      {wardrobe && <Wardrobe onClose={() => setWardrobe(false)} />}
    </main>
  );
}
