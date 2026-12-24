"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { useText } from "@/i18n";
import { useSettings } from "@/lib/settings";
import { loadBest, loadLast, loadRound } from "@/lib/storage";
import { useWardrobe } from "@/lib/wardrobe";
import { hasWebGL } from "@/lib/webgl";
import { Courses, courses, type Saved } from "./Courses";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { Credit, Settings } from "./Settings";
import { Wardrobe } from "./Wardrobe";

const Backdrop = dynamic(() => import("@/scene/Backdrop").then((m) => m.Backdrop), { ssr: false });

/** Pixels at the bottom of the page that the keyboard of a phone covers. */
function useKeyboard(): number {
  const [high, setHigh] = useState(0);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const look = () => {
      const hidden = window.innerHeight - view.height - view.offsetTop;
      // A page that is zoomed in is smaller too, and bars of the browser are no keyboard.
      setHigh(view.scale > 1.01 || hidden < 90 ? 0 : Math.round(hidden));
    };
    view.addEventListener("resize", look);
    view.addEventListener("scroll", look);
    return () => {
      view.removeEventListener("resize", look);
      view.removeEventListener("scroll", look);
    };
  }, []);
  return high;
}

export function Home() {
  const { t, lang } = useText();
  const init = useSettings((s) => s.init);
  const dress = useWardrobe((s) => s.init);
  const [saved, setSaved] = useState<Saved>({ best: {}, rounds: {}, last: null });
  const [settings, setSettings] = useState(false);
  const [wardrobe, setWardrobe] = useState(false);
  const [scene, setScene] = useState<"off" | "loading" | "ready">("off");
  /** Course that the camera flies to. */
  const [picked, setPicked] = useState<string | null>(null);
  const keyboard = useKeyboard();
  const ready = useCallback(() => setScene("ready"), []);
  const covered = settings || wardrobe;

  useEffect(() => {
    init();
    dress();
    setSaved({ best: loadBest(), rounds: Object.fromEntries(courses.map((c) => [c.id, loadRound(c.id, c.holes)])), last: loadLast() });
    // The page is usable at once, the scene joins in when the browser has a moment.
    if (!hasWebGL()) return;
    const later = setTimeout(() => setScene("loading"), 120);
    return () => clearTimeout(later);
  }, [init, dress]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <main className="home">
      <div className={`backdrop ${scene === "ready" ? "ready" : ""}`} aria-hidden="true">
        {scene !== "off" && (
          <div className="backdrop-scene">
            <Backdrop course={picked} paused={covered} onReady={ready} />
          </div>
        )}
      </div>
      <div className="home-front" style={{ "--keyboard": `${keyboard}px` } as CSSProperties}>
        <header className="home-head">
          <div className="home-name">
            <h1><Logo /></h1>
            <p>{t("app.lead")}</p>
          </div>
          <div className="home-tools">
            <button type="button" className="icon-btn" onClick={() => setSettings(true)} aria-label={t("settings.title")}>
              <Icon name="gear" />
            </button>
            <button type="button" className="icon-btn" onClick={() => setWardrobe(true)} aria-label={t("wardrobe.title")}>
              <Icon name="hanger" />
            </button>
          </div>
        </header>
        <Courses saved={saved} asleep={covered} onPick={setPicked} />
        <Credit className="home-credit" />
      </div>
      {settings && <Settings onClose={() => setSettings(false)} />}
      {wardrobe && <Wardrobe onClose={() => setWardrobe(false)} />}
    </main>
  );
}
