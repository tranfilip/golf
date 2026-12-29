"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { formatToPar } from "@/game/rules";
import { useText, type Key } from "@/i18n";
import { takeBack, type Back } from "@/lib/account/back";
import { PROVIDERS, type Provider } from "@/lib/account/config";
import { NICKNAME, nicknameTrouble, tidyNickname } from "@/lib/account/nickname";
import type { Played } from "@/lib/account/signin";
import { useAccount, type Trouble, type User } from "@/lib/account/state";
import { privacyOf } from "@/lib/address";
import { titleOf } from "@/lib/courses";
import { loadHistory, read, saveAway, write } from "@/lib/storage";
import { courses } from "./Courses";
import { GoogleLogo } from "./GoogleLogo";
import { Sheet } from "./Sheet";

/** All that talks to Supabase. It is loaded when somebody really wants something from it. */
const signin = () => import("@/lib/account/signin");
type Signin = Awaited<ReturnType<typeof signin>>;

/** Seconds until Supabase sends another e-mail to the same address, and milliseconds for which a link and a code hold. */
const AGAIN = 60;
const HOLDS = 60 * 60_000;
/** Digits of the code, the same number as in the settings of Supabase. */
const DIGITS = 6;
const ROUNDS = 20;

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
  const { t } = useText();
  const known = useAccount((s) => s.nickname);
  /** Null until somebody types. What comes from the account meanwhile is shown right away then. */
  const [typed, setTyped] = useState<string | null>(null);
  const { busy, wrong, setWrong, run } = useTask();
  /** Made of the name from Google for somebody who has no nickname yet. Others will see it, so only the player can save it. */
  const [offered, setOffered] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    void signin().then(async (s) => {
      if (await s.loadNickname(user.id)) return;
      const name = await s.suggestNickname();
      if (!gone) setOffered(name);
    }).catch(() => {});
    return () => void (gone = true);
  }, [user.id]);
  const text = typed ?? known ?? offered ?? "";
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const name = tidyNickname(text);
    const trouble = nicknameTrouble(name);
    if (trouble) return setWrong(trouble === "word" ? "nickname" : trouble);
    if (await run((s) => s.saveNickname(user.id, name))) setTyped(null);
  };
  return (
    <form className="fields" onSubmit={save}>
      <div className="field-row">
        <label className="field">
          {t("account.nickname")}
          <input
            type="text" value={text} maxLength={NICKNAME.max} autoComplete="nickname" autoCapitalize="words" autoCorrect="off" spellCheck={false} enterKeyHint="done"
            onChange={(e) => {
              setTyped(e.target.value);
              setWrong(null);
            }}
          />
        </label>
        <button type="submit" className="btn" disabled={busy || tidyNickname(text) === (known ?? "")}>{t("account.saveNickname")}</button>
      </div>
      <Problem wrong={wrong} />
      <p className="note">{offered && !known && typed === null ? t("account.offered") : t("account.nicknameNote", NICKNAME)}</p>
    </form>
  );
}

/** What is on its way or has not been sent yet comes from the device, all the rest from the account. */
function Rounds() {
  const { t, lang } = useText();
  const at = useAccount((s) => s.at);
  const [played, setPlayed] = useState<Played[]>([]);
  useEffect(() => {
    let gone = false;
    const own: Played[] = loadHistory().map((r) => ({ id: r.id, courseId: r.courseId, strokes: r.scores.reduce((a, b) => a + b, 0), par: r.pars.reduce((a, b) => a + b, 0), at: r.at }));
    const show = (more: Played[]) => setPlayed([...new Map([...more, ...own].map((r) => [r.id, r])).values()].sort((a, b) => b.at - a.at).slice(0, ROUNDS));
    show([]);
    void signin().then((s) => s.loadPlayed(ROUNDS)).then((more) => !gone && show(more)).catch(() => {});
    return () => void (gone = true);
  }, [at]);
  const date = new Intl.DateTimeFormat(lang, { day: "numeric", month: "numeric", year: "numeric" });
  return (
    <section className="part">
      <h3>{t("account.played")}</h3>
      {played.length ? (
        <ul className="played">
          {played.map((r) => {
            const course = courses.find((c) => c.id === r.courseId);
            return (
              <li key={r.id}>
                <span>{course ? titleOf(course, lang) : r.courseId}<small>{date.format(r.at)}</small></span>
                <strong>{r.strokes}<small>{formatToPar(r.strokes - r.par)}</small></strong>
              </li>
            );
          })}
        </ul>
      ) : <p className="note">{t("account.nothing")}</p>}
    </section>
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
      <Rounds />
      <div className="stack">
        <button type="button" className="btn plain" disabled={busy} onClick={() => void run((s) => s.leave())}>{t("account.out")}</button>
        <button type="button" className={sure ? "btn danger" : "btn plain"} disabled={busy} onClick={() => (sure ? void run((s) => s.remove()) : setSure(true))}>
          {t(sure ? "account.deleteSure" : "account.delete")}
        </button>
        <Problem wrong={wrong} />
        <p className="note">{t("account.deleteNote")}</p>
        <Privacy />
      </div>
    </>
  );
}

/**
 * Signing in, and what there is to an account once somebody has.
 * @param front the course in front on the home page, so that it is there again after a way through Google
 */
export function Profile({ front, onClose }: { front: string | null; onClose(): void }) {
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
  return (
    <Sheet title={t("account.title")} onClose={onClose}>
      {back ? <p aria-live="polite">{t("account.finishing")}</p> : user ? <Account key={user.id} user={user} /> : <SignIn failed={failed} front={front} />}
    </Sheet>
  );
}
