"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import index from "@/game/course/index.json";
import type { CourseSummary } from "@/game/course/types";
import { formatToPar, type Round } from "@/game/rules";
import { useText } from "@/i18n";
import { useSettings } from "@/lib/settings";
import { isStarted, loadBest, loadRound, type Best } from "@/lib/storage";
import { Icon } from "./Icon";
import { Credit, Settings } from "./Settings";

const courses = index as CourseSummary[];

type Saved = { best: Record<string, Best>; rounds: Record<string, Round | null> };

function CourseCard({ course, best, round }: { course: CourseSummary; best?: Best; round?: Round | null }) {
  const { t, count } = useText();
  const going = isStarted(round ?? null);
  const done = round?.scores.length ?? 0;
  return (
    <article className="course">
      <Image src={`/img/${course.id}.webp`} alt="" width={720} height={440} className="course-img" priority />
      <div className="course-body">
        <h3>{course.name}</h3>
        <p className="course-meta">
          <span>{course.city}</span>
          <span>{count("holes", course.holes)}</span>
          <span>{t("home.par", { n: course.par })}</span>
        </p>
        {going ? (
          <div className="course-progress">
            <span>{t("home.progress", { n: done + 1, total: course.holes })}</span>
            <progress className="bar" value={done} max={course.holes} aria-label={t("home.progress", { n: done + 1, total: course.holes })} />
          </div>
        ) : course.layout === "estimated" ? (
          <p className="course-note">{t("home.estimated")}</p>
        ) : null}
        <div className="course-foot">
          <p className="course-best">
            <span>{t("home.best")}</span>
            {best ? (
              <strong>
                {best.strokes} <small>{formatToPar(best.strokes - course.par)}</small>
              </strong>
            ) : (
              <strong className="none">{t("home.noBest")}</strong>
            )}
          </p>
          <Link className="btn" href={`/hra/${course.id}`} aria-label={`${t(going ? "home.continue" : "home.play")}: ${course.name}`}>
            {t(going ? "home.continue" : "home.play")}
          </Link>
        </div>
      </div>
    </article>
  );
}

export function Home() {
  const { t, lang } = useText();
  const init = useSettings((s) => s.init);
  const [saved, setSaved] = useState<Saved>({ best: {}, rounds: {} });
  const [settings, setSettings] = useState(false);

  useEffect(() => {
    init();
    setSaved({ best: loadBest(), rounds: Object.fromEntries(courses.map((c) => [c.id, loadRound(c.id, c.holes)])) });
  }, [init]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <main className="home">
      <header className="hero">
        <div className="hero-text">
          <h1>{t("app.name")}</h1>
          <p>{t("app.lead")}</p>
        </div>
        <button type="button" className="icon-btn" onClick={() => setSettings(true)} aria-label={t("settings.title")}>
          <Icon name="gear" />
        </button>
        <Image src="/img/hero.webp" alt="" width={1600} height={760} className="hero-img" priority sizes="100vw" />
      </header>
      <section className="courses" aria-label={t("home.pick")}>
        <h2>{t("home.pick")}</h2>
        <div className="course-list">
          {courses.map((c) => (
            <CourseCard key={c.id} course={c} best={saved.best[c.id]} round={saved.rounds[c.id]} />
          ))}
        </div>
      </section>
      <footer className="home-foot">
        <Credit />
      </footer>
      {settings && <Settings onClose={() => setSettings(false)} />}
    </main>
  );
}
