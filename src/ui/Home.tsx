"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState, type CSSProperties } from "react";
import { useText } from "@/i18n";
import { pathOf } from "@/lib/address";
import { getReady } from "@/lib/early";
import { show } from "@/lib/inside";
import { useSettings } from "@/lib/settings";
import { loadBest, loadLast, loadRound, type Lang } from "@/lib/storage";
import { renewAtHome } from "@/lib/version";
import { useWardrobe } from "@/lib/wardrobe";
import { Backdrop } from "./Backdrop";
import { Courses, courses, type Saved } from "./Courses";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { Settings, Sources } from "./Settings";
import { useAddress } from "./useAddress";
import { Wardrobe } from "./Wardrobe";

/** Takes the pictures behind this page, see scripts/render-previews.mjs. A build for the players does not even have it in its files, on this page nothing is ever drawn in 3D. */
const Studio = process.env.NODE_ENV === "production" ? null : dynamic(() => import("@/scene/Studio").then((m) => m.Studio), { ssr: false });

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

export function Home({ titles }: { titles: Record<Lang, string> }) {
  const { t, lang } = useText();
  const init = useSettings((s) => s.init);
  const dress = useWardrobe((s) => s.init);
  const [saved, setSaved] = useState<Saved>({ best: {}, rounds: {}, last: null });
  const [settings, setSettings] = useState(false);
  const [wardrobe, setWardrobe] = useState(false);
  /** Course that is seen behind the cards, once the player has picked one. */
  const [picked, setPicked] = useState<string | null>(null);
  /** The course in front and those next to it, the closest ones first. */
  const [around, setAround] = useState<string[]>([]);
  /** What the camera of the studio is to look at, only while the game is being developed. */
  const [studio, setStudio] = useState<string | null>(null);
  const keyboard = useKeyboard();
  const covered = settings || wardrobe;
  const router = useRouter();
  /** The tutorial needs a hole, the course in the middle has one. */
  const tutorial = async () => {
    // The rules of the game come with it, the cards do not have to wait for them.
    (await import("@/game/tutorial")).startTutorial();
    router.push(pathOf(lang, picked ?? saved.last ?? courses[0].id));
  };

  useEffect(() => {
    init();
    dress();
    setSaved({ best: loadBest(), rounds: Object.fromEntries(courses.map((c) => [c.id, loadRound(c.id, c.holes)])), last: loadLast() });
    if (!Studio) return;
    setStudio(new URLSearchParams(window.location.search).get("studio"));
    show({ studio: setStudio });
  }, [init, dress]);
  useAddress(titles);
  // Only here and between two holes, nobody is in the middle of anything.
  useEffect(() => (covered ? undefined : renewAtHome()), [covered]);

  // The course that will be played, if any. Settings and clothes may change something about it, so it has to wait for them.
  const front = around[0];
  useEffect(() => (covered || studio || !front ? undefined : getReady(front, () => router.prefetch(pathOf(lang, front)))), [front, covered, studio, router, lang]);

  return (
    <main className="home">
      {Studio && studio ? <Studio name={studio} /> : <Backdrop course={picked} around={around} />}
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
        <Courses saved={saved} asleep={covered} onPick={setPicked} onRest={setAround} />
        <Sources className="on-home" />
      </div>
      {settings && <Settings onClose={() => setSettings(false)} onTutorial={tutorial} />}
      {wardrobe && <Wardrobe onClose={() => setWardrobe(false)} />}
    </main>
  );
}
