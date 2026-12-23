"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import index from "@/game/course/index.json";
import type { CourseSummary } from "@/game/course/types";
import { formatToPar, type Round } from "@/game/rules";
import { useText } from "@/i18n";
import { useSettings } from "@/lib/settings";
import { isStarted, loadBest, loadRound, type Best } from "@/lib/storage";
import { hasWebGL } from "@/lib/webgl";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { Credit, Settings } from "./Settings";

const Backdrop = dynamic(() => import("@/scene/Backdrop").then((m) => m.Backdrop), { ssr: false });

const courses = index as CourseSummary[];

type Saved = { best: Record<string, Best>; rounds: Record<string, Round | null> };

function CourseCard({ course, best, round }: { course: CourseSummary; best?: Best; round?: Round | null }) {
  const { t, count } = useText();
  const going = isStarted(round ?? null);
  const done = round?.scores.length ?? 0;
  return (
    <article className="course">
      <div className="course-img">
        <Image src={`/img/${course.id}.webp`} alt="" fill sizes="(min-width: 640px) 200px, 34vw" priority />
      </div>
      <div className="course-body">
        <h3>{course.name}</h3>
        <p className="course-meta">
          <span>{course.city}</span>
          <span>{count("holes", course.holes)}</span>
          <span>{t("home.par", { n: course.par })}</span>
        </p>
        <div className="course-foot">
          {going ? (
            <p className="course-state">
              <span>{t("home.progress", { n: done + 1, total: course.holes })}</span>
              <progress className="bar" value={done} max={course.holes} aria-label={t("home.progress", { n: done + 1, total: course.holes })} />
            </p>
          ) : (
            <p className="course-state">
              <span>{t(best ? "home.best" : "home.noBest")}</span>
              {best && (
                <strong>
                  {best.strokes} <small>{formatToPar(best.strokes - course.par)}</small>
                </strong>
              )}
            </p>
          )}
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
  const [scene, setScene] = useState<"off" | "loading" | "ready">("off");
  const ready = useCallback(() => setScene("ready"), []);

  useEffect(() => {
    init();
    setSaved({ best: loadBest(), rounds: Object.fromEntries(courses.map((c) => [c.id, loadRound(c.id, c.holes)])) });
    // The page is usable at once, the scene joins in when the browser has a moment.
    if (!hasWebGL()) return;
    const later = setTimeout(() => setScene("loading"), 120);
    return () => clearTimeout(later);
  }, [init]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <main className="home">
      <div className={`backdrop ${scene === "ready" ? "ready" : ""}`} aria-hidden="true">
        {scene !== "off" && (
          <div className="backdrop-scene">
            <Backdrop paused={settings} onReady={ready} />
          </div>
        )}
      </div>
      <header className="home-head">
        <h1><Logo /></h1>
        <p>{t("app.lead")}</p>
      </header>
      <button type="button" className="icon-btn home-settings" onClick={() => setSettings(true)} aria-label={t("settings.title")}>
        <Icon name="gear" />
      </button>
      <section className="courses" aria-label={t("home.pick")}>
        {courses.map((c) => (
          <CourseCard key={c.id} course={c} best={saved.best[c.id]} round={saved.rounds[c.id]} />
        ))}
      </section>
      <Credit className="home-credit" />
      {settings && <Settings onClose={() => setSettings(false)} />}
    </main>
  );
}
