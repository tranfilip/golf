"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useText, type Key } from "@/i18n";
import { cameBack, takeBack, type Back } from "@/lib/account/back";
import { ACCOUNTS, PROVIDERS, type Provider } from "@/lib/account/config";
import { NICKNAME, nicknameTrouble, tidyNickname } from "@/lib/account/nickname";
import { useAccount, type Trouble, type User } from "@/lib/account/state";
import { privacyOf } from "@/lib/address";
import { read, saveAway, write } from "@/lib/storage";
import { Awards } from "./Awards";
import { GoogleLogo } from "./GoogleLogo";
import { Sheet } from "./Sheet";
import { Stats } from "./Stats";

/** All that talks to Supabase. It is loaded when somebody really wants something from it. */
const signin = () => import("@/lib/account/signin");
type Signin = Awaited<ReturnType<typeof signin>>;

/** Seconds until Supabase sends another e-mail to the same address, and milliseconds for which a link and a code hold. */
const AGAIN = 60;
const HOLDS = 60 * 60_000;
const DAY = 86_400_000;
/** Digits of the code, the same number as in the settings of Supabase. */
const DIGITS = 6;

/** The address that an e-mail has been sent to. An iPhone may close the game while its owner looks for the code, so it is remembered. */
type Asked = { email: string; at: number };
const ASKED = "asked";
const loadAsked = (): Asked | null => {
  const asked = read<Asked>(ASKED);
  return asked && typeof asked.email === "string" && Date.now() - asked.at < HOLDS ? asked : null;
};

type Wrong = Trouble | "length" | "signs";
/** Does one thing at a time and remembers what went wrong with it. */
function useTask() {
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<Wrong | null>(null);
  const run = useCallback(async (task: (all: Signin) => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setWrong(null);
    try {
      await task(await signin());
      return true;
    } catch (error) {
      // Anything but a word of ours is a part of the game that could not be loaded.
      setWrong(typeof error === "string" ? (error as Trouble) : navigator.onLine === false ? "offline" : "other");
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, wrong, setWrong, run };
}

function Problem({ wrong }: { wrong: Wrong | null }) {
  const { t } = useText();
  return <p className="wrong" role="alert" hidden={!wrong}>{wrong && t(`account.trouble.${wrong}`, NICKNAME)}</p>;
}

function Privacy() {
  const { t, lang } = useText();
  return <p className="note"><a href={privacyOf(lang)} target="_blank" rel="noreferrer">{t("account.privacy")}</a></p>;
}

function SignIn({ failed, front }: { failed: Trouble | null; front: string | null }) {
  const { t, lang } = useText();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [asked, setAsked] = useState<Asked | null>(loadAsked);
  const [left, setLeft] = useState(0);
  const { busy, wrong, setWrong, run } = useTask();
  useEffect(() => void (failed && setWrong(failed)), [failed, setWrong]);
  useEffect(() => {
    if (!asked) return;
    const look = () => setLeft(Math.max(0, Math.ceil(AGAIN - (Date.now() - asked.at) / 1000)));
    look();
    const timer = setInterval(look, 1000);
    return () => clearInterval(timer);
  }, [asked]);

  const remember = (now: Asked | null) => {
    write(ASKED, now);
    setAsked(now);
    setCode("");
  };
  const send = async (to: string) => {
    if (await run((s) => s.sendLink(to, lang))) remember({ email: to, at: Date.now() });
  };
  const enter = async (whole: string) => {
    if (asked && (await run((s) => s.useCode(asked.email, whole)))) write(ASKED, null);
  };
  const leaveFor = (provider: Provider) => {
    saveAway(front);
    void run((s) => s.signInWith(provider));
  };
  /** Takes the digits out of whatever has been typed or pasted, and signs in with the last one of them. */
  const type = (text: string) => {
    const now = text.replace(/\D/g, "").slice(0, DIGITS);
    if (busy || now === code) return;
    setCode(now);
    if (now.length === DIGITS) void enter(now);
  };

  if (asked)
    return (
      <>
        <p>{t("account.sent", { email: asked.email })}</p>
        <form className="fields" onSubmit={(e) => (e.preventDefault(), void enter(code))}>
          <label className="field">
            {t("account.code")}
            {/* No maxLength: it would cut a pasted code with spaces before they are taken out. */}
            <input
              className="code" type="text" inputMode="numeric" autoComplete="one-time-code" enterKeyHint="go" required value={code}
              onChange={(e) => type(e.target.value)}
            />
          </label>
          <Problem wrong={wrong} />
          <button type="submit" className="btn wide" disabled={busy || code.length < DIGITS}>{t("account.enter")}</button>
          <button type="button" className="btn plain" disabled={busy || left > 0} onClick={() => void send(asked.email)}>
            {left > 0 ? t("account.againIn", { n: left }) : t("account.again")}
          </button>
          <button type="button" className="btn plain" disabled={busy} onClick={() => (setWrong(null), remember(null))}>{t("account.otherEmail")}</button>
          <p className="note">{t("account.spare")}</p>
        </form>
      </>
    );
  return (
    <>
      <p>{t("account.why")}</p>
      {PROVIDERS.length > 0 && (
        <div className="providers">
          {PROVIDERS.map((provider) => (
            <button key={provider} type="button" className={`btn wide ${provider}`} disabled={busy} onClick={() => leaveFor(provider)}>
              {provider === "google" && <GoogleLogo />}
              {t(`account.with.${provider}`)}
            </button>
          ))}
          <p className="or">{t("account.or")}</p>
        </div>
      )}
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault();
          void send(email.trim().toLowerCase());
        }}
      >
        <label className="field">
          {t("account.email")}
          <input type="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="send" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <Problem wrong={wrong} />
        <button type="submit" className="btn wide" disabled={busy}>{t("account.send")}</button>
        <p className="note">{t("account.noPassword")}</p>
        <Privacy />
      </form>
    </>
  );
}

function Nickname({ user }: { user: User }) {
  const { t, lang } = useText();
  const known = useAccount((s) => s.nickname);
  /** Null until somebody types. What comes from the account meanwhile is shown right away then. */
  const [typed, setTyped] = useState<string | null>(null);
  const { busy, wrong, setWrong, run } = useTask();
  /** Made of the name from Google for somebody who has no nickname yet. Others will see it, so only the player can save it. */
  const [offered, setOffered] = useState<string | null>(null);
  /** Until when the nickname stays as it is, null if it may be changed. Undefined until the account answers, nobody should write a name for nothing. */
  const [until, setUntil] = useState<number | null>();
  useEffect(() => {
    let gone = false;
    void signin().then((s) => s.nicknameLock()).catch(() => null).then((lock) => void (gone || setUntil(lock)));
    void signin().then(async (s) => {
      if (await s.loadNickname(user.id)) return;
      const name = await s.suggestNickname();
      if (!gone) setOffered(name);
    }).catch(() => {});
    return () => void (gone = true);
  }, [user.id]);
  const locked = !!until;
  const text = (locked ? null : typed) ?? known ?? offered ?? "";
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const name = tidyNickname(text);
    const trouble = nicknameTrouble(name);
    if (trouble) return setWrong(trouble === "word" ? "nickname" : trouble);
    const saved = await run(async (s) => {
      try {
        await s.saveNickname(user.id, name);
      } catch (error) {
        // Another device has been faster, so its name is the one to be shown.
        if (error === "early") await s.loadNickname(user.id).catch(() => {});
        throw error;
      } finally {
        setUntil(await s.nicknameLock());
      }
    });
    if (saved) setTyped(null);
  };
  /** The hour matters only on the last day. */
  const day = (at: number) =>
    new Intl.DateTimeFormat(lang, { day: "numeric", month: lang === "cs" ? "numeric" : "short", ...(at - Date.now() < DAY && { hour: "numeric", minute: "2-digit" }) }).format(at);
  return (
    <form className="fields" onSubmit={save}>
      <div className="field-row">
        <label className="field">
          {t("account.nickname")}
          <input
            type="text" value={text} maxLength={NICKNAME.max} autoComplete="nickname" autoCapitalize="words" autoCorrect="off" spellCheck={false} enterKeyHint="done"
            disabled={locked} readOnly={until === undefined}
            onChange={(e) => {
              setTyped(e.target.value);
              setWrong(null);
            }}
          />
        </label>
        <button type="submit" className="btn" disabled={busy || until !== null || tidyNickname(text) === (known ?? "")}>{t("account.saveNickname")}</button>
      </div>
      <Problem wrong={wrong} />
      <p className="note">{until ? t("account.nicknameLocked", { date: day(until) }) : offered && !known && typed === null ? t("account.offered") : t("account.nicknameNote", NICKNAME)}</p>
    </form>
  );
}

function Account({ user }: { user: User }) {
  const { t, lang } = useText();
  const { sync, at } = useAccount();
  const [sure, setSure] = useState(false);
  const { busy, wrong, run } = useTask();
  const saved = at && sync === "idle" ? t("account.saved", { time: new Intl.DateTimeFormat(lang, { dateStyle: "short", timeStyle: "short" }).format(at) }) : null;
  const state: Key = sync === "failed" ? "account.waiting" : "account.saving";
  return (
    <>
      <p className="who">{user.email}</p>
      <p className="note" aria-live="polite">{saved ?? t(state)}</p>
      <Nickname user={user} />
      <div className="stack">
        <button type="button" className="btn plain" disabled={busy} onClick={() => void run((s) => s.leave())}>{t("account.out")}</button>
        <button type="button" className="btn danger" disabled={busy} onClick={() => (sure ? void run((s) => s.remove()) : setSure(true))}>
          {t(sure ? "account.deleteSure" : "account.delete")}
        </button>
        <Problem wrong={wrong} />
        <p className="note">{t("account.deleteNote")}</p>
        <Privacy />
      </div>
    </>
  );
}

/** Without accounts, as in a preview without the keys to them, there is nothing to sign in to. */
const TABS = (["stats", "awards", "account"] as const).filter((tab) => tab !== "account" || ACCOUNTS);
type Tab = (typeof TABS)[number];

/** Signing in, and what there is to an account once somebody has. */
function AccountPart({ front }: { front: string | null }) {
  const { t } = useText();
  const user = useAccount((s) => s.user);
  /** Somebody has come here through a link from an e-mail or from Google. */
  const [back, setBack] = useState<Back | null>(null);
  const [failed, setFailed] = useState<Trouble | null>(null);
  useEffect(() => {
    const now = takeBack();
    if (!now) return;
    setBack(now);
    void signin().then((s) => s.comeBack(now)).then(() => write(ASKED, null), (error: unknown) => setFailed(typeof error === "string" ? (error as Trouble) : "offline")).finally(() => setBack(null));
  }, []);
  return back ? <p aria-live="polite">{t("account.finishing")}</p> : user ? <Account key={user.id} user={user} /> : <SignIn failed={failed} front={front} />;
}

/**
 * Everything about the player. Statistics and achievements are on the device, so they are there without an account too.
 * @param front the course in front on the home page, so that it is there again after a way through Google
 */
export function Profile({ front, onClose }: { front: string | null; onClose(): void }) {
  const { t } = useText();
  // Whoever is in the middle of signing in goes on with it.
  const [tab, setTab] = useState<Tab>(() => (ACCOUNTS && (cameBack() || (!useAccount.getState().user && loadAsked())) ? "account" : "stats"));
  const tabs = useRef<HTMLDivElement>(null);
  const walk = (e: KeyboardEvent) => {
    const at = TABS.indexOf(tab);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + TABS.length) % TABS.length;
    setTab(TABS[next]);
    (tabs.current?.children[next] as HTMLElement).focus();
  };
  const parts = { stats: <Stats />, awards: <Awards />, account: <AccountPart front={front} /> };
  return (
    <Sheet
      title={t("account.title")} onClose={onClose}
      book={{
        shown: tab,
        tabs: (
          <div className="choice-row sheet-tabs" role="tablist" aria-label={t("profile.parts")} ref={tabs} onKeyDown={walk}>
            {TABS.map((id) => (
              <button key={id} type="button" role="tab" id={`tab-${id}`} aria-controls="profile-panel" aria-selected={id === tab} tabIndex={id === tab ? 0 : -1} onClick={() => setTab(id)}>
                {t(`profile.${id}`)}
              </button>
            ))}
          </div>
        ),
      }}
    >
      <div role="tabpanel" id="profile-panel" aria-labelledby={`tab-${tab}`}>{parts[tab]}</div>
    </Sheet>
  );
}
