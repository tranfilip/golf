"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { DAYTIMES } from "@/game/daylight";
import { GIMME } from "@/game/rules";
import { sound } from "@/game/sound";
import { WEATHER_CHOICE } from "@/game/weather";
import { useText } from "@/i18n";
import { privacyOf } from "@/lib/address";
import { askInstall, usePwa } from "@/lib/pwa";
import { useSettings } from "@/lib/settings";
import { CHANNELS, QUALITIES, slideTo, VOLUMES, type Channel } from "@/lib/storage";
import { Icon } from "./Icon";
import { Install } from "./Install";
import { Sheet } from "./Sheet";

/** @param wide long names, on a phone they stand in two rows */
function Choice<T extends string | boolean>({ label, note, value, options, wide, onChange }: {
  label: string; note?: string; wide?: boolean; value: T; options: { value: T; text: string }[]; onChange(v: T): void;
}) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div className={options.length > 4 ? "choice-row many" : wide ? "choice-row pairs" : "choice-row"}>
        {options.map((o) => (
          <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
            {o.text}
          </button>
        ))}
      </div>
      {note && <p className="note">{note}</p>}
    </fieldset>
  );
}

/** Slider of one group of sounds and the button that turns it off and back on. */
function Volume({ channel }: { channel: Channel }) {
  const { t } = useText();
  const { volumes, set } = useSettings();
  const { on, level } = volumes[channel];
  const heard = on && level > 0;
  // Turned off it stands at 0. What it goes back to stays in `level`.
  const shown = heard ? level : 0;
  const before = useRef(level);
  /** Only the button sends the slider on its way. In a hand it has to be where the hand is. */
  const [glide, setGlide] = useState(false);
  const take = () => {
    before.current = level;
    setGlide(false);
  };
  const name = t(`settings.volume.${channel}`);
  const change = (now: { on: boolean; level: number }) => set({ volumes: { ...volumes, [channel]: now } });
  const preview = () => sound.preview(channel);
  return (
    <div className="volume">
      <label htmlFor={`volume-${channel}`}>{name}</label>
      <output htmlFor={`volume-${channel}`}>{heard ? t("percent", { n: level }) : t("settings.muted")}</output>
      <button
        type="button" className="icon-btn" aria-label={t(heard ? "settings.mute" : "settings.unmute", { name })}
        onClick={() => {
          setGlide(true);
          change({ on: !heard, level: level || VOLUMES[channel].level });
          preview();
        }}
      >
        <Icon name={heard ? "soundOn" : "soundOff"} />
      </button>
      <input
        id={`volume-${channel}`} type="range" className={`slider${heard ? "" : " off"}${glide ? " glide" : ""}`} min={0} max={100} step={5} value={shown}
        aria-valuetext={heard ? t("percent", { n: level }) : t("settings.muted")} style={{ "--level": shown / 100, "--value": shown / 100 } as CSSProperties}
        onPointerDown={take} onKeyDown={(e) => !e.repeat && take()}
        onChange={(e) => change(slideTo(Number(e.target.value), before.current))} onPointerUp={preview} onKeyUp={(e) => e.key !== "Tab" && preview()}
      />
    </div>
  );
}

export function Settings({ open, onClose, onTutorial, onRestart, onLeave }: { /** See Sheet.tsx. */ open?: boolean; onClose(): void; onTutorial(): void; onRestart?(): void; onLeave?(): void }) {
  const { t, distance } = useText();
  const s = useSettings();
  const [sure, setSure] = useState(false);
  const install = usePwa((p) => p.install);
  const [guide, setGuide] = useState(false);
  const [about, setAbout] = useState(false);
  if (guide) return <Install key="install" onClose={() => setGuide(false)} />;
  if (about) return <About key="about" onClose={() => setAbout(false)} />;
  return (
    <Sheet title={t("settings.title")} open={open} onClose={onClose}>
      <Choice
        label={t("settings.lang")} value={s.lang} onChange={(lang) => s.set({ lang })}
        options={[{ value: "cs", text: "Čeština" }, { value: "en", text: "English" }]}
      />
      <Choice
        label={t("settings.units")} value={s.units} onChange={(units) => s.set({ units })}
        options={[{ value: "m", text: t("settings.metres") }, { value: "yd", text: t("settings.yards") }]}
      />
      <Choice
        wide label={t("settings.quality")} note={t("settings.qualityNote")} value={s.quality} onChange={(quality) => s.set({ quality })}
        options={QUALITIES.map((value) => ({ value, text: t(`quality.${value}`) }))}
      />
      <fieldset className="choice">
        <legend>{t("settings.sound")}</legend>
        {CHANNELS.map((c) => <Volume key={c} channel={c} />)}
      </fieldset>
      <Choice
        label={t("settings.gimme")} note={t("settings.gimmeNote", { d: distance(GIMME) })} value={s.gimme} onChange={(gimme) => s.set({ gimme })}
        options={[{ value: true, text: t("settings.on") }, { value: false, text: t("settings.off") }]}
      />
      <Choice
        label={t("settings.skipMoves")} note={t("settings.skipMovesNote")} value={s.skipMoves} onChange={(skipMoves) => s.set({ skipMoves })}
        options={[{ value: true, text: t("settings.on") }, { value: false, text: t("settings.off") }]}
      />
      <Choice
        label={t("settings.tracer")} value={s.tracer} onChange={(tracer) => s.set({ tracer })}
        options={[{ value: true, text: t("settings.on") }, { value: false, text: t("settings.off") }]}
      />
      <Choice
        label={t("settings.realWeather")} note={t("settings.realWeatherNote")} value={s.realWeather} onChange={(realWeather) => s.set({ realWeather })}
        options={[{ value: true, text: t("settings.weatherOn") }, { value: false, text: t("settings.weatherOff") }]}
      />
      {!s.realWeather && (
        <>
          <Choice
            label={t("settings.daytime")} value={s.daytime} onChange={(daytime) => s.set({ daytime })}
            options={DAYTIMES.map((value) => ({ value, text: t(`daytime.${value}`) }))}
          />
          <Choice
            label={t("settings.weather")} value={s.weather} onChange={(weather) => s.set({ weather })}
            options={WEATHER_CHOICE.map((value) => ({ value, text: t(`weather.${value}`) }))}
          />
        </>
      )}
      <div className="stack">
        <button type="button" className="btn plain" onClick={onTutorial}>
          <Icon name="help" size={20} />
          {t("settings.tutorial")}
        </button>
        {install && (
          <button type="button" className="btn plain" onClick={() => (install === "ios" ? setGuide(true) : void askInstall())}>
            <Icon name="install" size={20} />
            {t("settings.install")}
          </button>
        )}
      </div>
      {onLeave && (
        <div className="stack">
          <button type="button" className="btn plain" onClick={onLeave}>
            <Icon name="back" size={20} />
            {t("settings.leave")}
          </button>
          <button
            type="button" className={sure ? "btn danger" : "btn plain"}
            onClick={() => (sure ? onRestart?.() : setSure(true))}
          >
            {t(sure ? "settings.restartSure" : "settings.restart")}
          </button>
          <p className="note">{t("settings.leaveNote")}</p>
        </div>
      )}
      <div className="stack">
        <button type="button" className="btn plain" onClick={() => setAbout(true)}>{t("settings.about")}</button>
      </div>
    </Sheet>
  );
}

function About({ onClose }: { onClose(): void }) {
  const { t, lang } = useText();
  return (
    <Sheet title={t("settings.about")} onClose={onClose}>
      <section className="about">
        <h3>{t("settings.data")}</h3>
        <p>{t("settings.dataText")}</p>
        <Credit />
        <p className="credit"><a href={privacyOf(lang)} target="_blank" rel="noreferrer">{t("account.privacy")}</a></p>
      </section>
    </Sheet>
  );
}

const LINKS = {
  map: "https://www.openstreetmap.org/copyright",
  photo: "https://ags.cuzk.gov.cz/opendata/",
  land: "https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM",
  weather: "https://open-meteo.com/",
};

/** Where the shapes of the courses, their heights and the weather come from, in full. */
function Credit() {
  const { t } = useText();
  return (
    <p className="credit">
      <a href={LINKS.map} target="_blank" rel="noreferrer">{t("credit")}</a>
      <a href={LINKS.photo} target="_blank" rel="noreferrer">{t("creditPhoto")}</a>
      <a href={LINKS.land} target="_blank" rel="noreferrer">{t("creditLand")}</a>
      <a href={LINKS.weather} target="_blank" rel="noreferrer">{t("creditWeather")}</a>
    </p>
  );
}

/** How long the sources stay unfolded, in milliseconds. */
const UNFOLDED = 5000;

/**
 * Small "i" in the corner that unfolds the sources for a while. All the licences ask for them wherever the data are shown.
 * `czech` stands for the photographs and the heights by ČÚZK, `land` for the heights of all other countries.
 */
export function Sources({ className, czech = true, land = true }: { className: string; czech?: boolean; land?: boolean }) {
  const { t } = useText();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const fold = setTimeout(() => setOpen(false), UNFOLDED);
    return () => clearTimeout(fold);
  }, [open]);
  return (
    <div className={`sources ${className}`}>
      <button type="button" aria-expanded={open} aria-label={t("credit.show")} onClick={() => setOpen(!open)}>i</button>
      {open && (
        <p className="credit">
          <a href={LINKS.map} target="_blank" rel="noreferrer">© OpenStreetMap</a>
          {czech && <a href={LINKS.photo} target="_blank" rel="noreferrer">© ČÚZK</a>}
          {land && <a href={LINKS.land} target="_blank" rel="noreferrer">Copernicus DEM</a>}
          <a href={LINKS.weather} target="_blank" rel="noreferrer">Open-Meteo</a>
        </p>
      )}
    </div>
  );
}
