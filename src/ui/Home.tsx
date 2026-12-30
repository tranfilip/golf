"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useText } from "@/i18n";
import { cameBack } from "@/lib/account/back";
import { keepInStep } from "@/lib/account/home";
import { useAccount } from "@/lib/account/state";
import { pathOf } from "@/lib/address";
import { getReady } from "@/lib/early";
import { useSettings } from "@/lib/settings";
import { loadBest, loadLast, loadRound, takeAway, type Lang } from "@/lib/storage";
import { renewAtHome } from "@/lib/version";
import { useWardrobe } from "@/lib/wardrobe";
import { Backdrop, type ShowBehind } from "./Backdrop";
import { Courses, courses, type Saved } from "./Courses";
import { Icon } from "./Icon";
import { Logo } from "./Logo";
import { Profile } from "./Profile";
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

const loadSaved = (last = loadLast()): Saved => ({ best: loadBest(), rounds: Object.fromEntries(courses.map((c) => [c.id, loadRound(c.id, c.holes)])), last });

/** Whoever is signed in sees the first letter of the nickname, or of the e-mail as long as there is none. */
function ProfileButton({ onClick }: { onClick(): void }) {
  const { t } = useText();
  const nickname = useAccount((s) => s.nickname);
  const email = useAccount((s) => s.user?.email);
  // Some letters become two when they are made big, as ß does.
  const [letter] = email === undefined ? [] : (nickname || email).toUpperCase();
  return (
    <button type="button" className="icon-btn" onClick={onClick} aria-label={letter && nickname ? t("account.open", { name: nickname }) : t("account.title")}>
      {letter ? <span className="initial" aria-hidden="true">{letter}</span> : <Icon name="person" />}
    </button>
  );
}

export function Home({ titles }: { titles: Record<Lang, string> }) {
  const { t, lang } = useText();
  const init = useSettings((s) => s.init);
  const dress = useWardrobe((s) => s.init);
  const [saved, setSaved] = useState<Saved>({ best: {}, rounds: {}, last: null });
  const [settings, setSettings] = useState(false);
  const [wardrobe, setWardrobe] = useState(false);
  const [profile, setProfile] = useState(false);
  const look = useAccount((s) => s.init);
  const player = useAccount((s) => s.user?.id);
  /** The course in front whenever the cards stand still. While they move only the picture behind them hears of it, see below. */
  const [front, setFront] = useState<string | null>(null);
  const behind = useRef<ShowBehind>(null);
  const show = useCallback((ids: string[]) => behind.current?.(ids), []);
  /** Whether the pictures behind the cards are being taken right now, only while the game is being developed. */
  const [studio, setStudio] = useState(false);
  const keyboard = useKeyboard();
  const covered = settings || wardrobe || profile;
  const router = useRouter();
  /** The tutorial needs a hole, the course in the middle has one. */
  const tutorial = async () => {
    // The rules of the game come with it, the cards do not have to wait for them.
    (await import("@/game/tutorial")).startTutorial();
    router.push(pathOf(lang, front ?? courses[0].id));
  };

  useEffect(() => {
    init();
    dress();
    look();
    // Through a link from an e-mail or from Google, on the same card as before.
    const back = cameBack();
    if (back) setProfile(true);
    setSaved(loadSaved((back && takeAway()) || undefined));
    if (Studio) setStudio(new URLSearchParams(window.location.search).has("studio"));
  }, [init, dress, look]);
  useAddress(titles);
  // Only here and between two holes, nobody is in the middle of anything.
  useEffect(() => (covered ? undefined : renewAtHome()), [covered]);

  // Whatever has been changed in the settings and in the wardrobe is sent as soon as they are closed.
  const changing = settings || wardrobe;
  useEffect(() => (changing || !player ? undefined : keepInStep(() => setSaved((s) => loadSaved(s.last ?? undefined)))), [changing, player]);

  // The course that will be played, if any. Settings and clothes may change something about it, so it has to wait for them.
  useEffect(() => (covered || studio || !front ? undefined : getReady(front, () => router.prefetch(pathOf(lang, front)))), [front, covered, studio, router, lang]);

  if (Studio && studio) return <Studio />;
  return (
    <main className="home">
      <Backdrop first={courses[0].id} ref={behind} />
      <div className="home-front" style={{ "--keyboard": `${keyboard}px` } as CSSProperties}>
        <header className="home-head">
          <div className="home-name">
            <h1><Logo /></h1>
          </div>
          <div className="home-tools">
            <button type="button" className="icon-btn" onClick={() => setSettings(true)} aria-label={t("settings.title")}>
              <Icon name="gear" />
            </button>
            <button type="button" className="icon-btn" onClick={() => setWardrobe(true)} aria-label={t("wardrobe.title")}>
              <Icon name="hanger" />
            </button>
            <ProfileButton onClick={() => setProfile(true)} />
          </div>
        </header>
        <Courses saved={saved} asleep={covered} onFront={show} onRest={setFront} />
        <Sources className="on-home" />
      </div>
      {settings && <Settings onClose={() => setSettings(false)} onTutorial={tutorial} />}
      {wardrobe && <Wardrobe onClose={() => setWardrobe(false)} />}
      {profile && <Profile front={front} onClose={() => setProfile(false)} />}
    </main>
  );
}
