"use client";

import { useState } from "react";
import { sound } from "@/game/sound";
import { useText } from "@/i18n";
import { useSettings } from "@/lib/settings";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";

/** One of a few values, side by side. */
function Choice<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; text: string }[]; onChange(v: T): void;
}) {
  return (
    <fieldset className="row">
      <legend>{label}</legend>
      <div className="choice">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
            {o.text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** The whole row turns something on and off. */
function Switch({ label, note, value, onChange }: { label: string; note?: string; value: boolean; onChange(v: boolean): void }) {
  return (
    <button type="button" className="row switch" role="switch" aria-checked={value} onClick={() => onChange(!value)}>
      <span className="row-text">
        <strong>{label}</strong>
        {note && <small>{note}</small>}
      </span>
      <i aria-hidden="true" />
    </button>
  );
}

export function Settings({ onClose, onRestart, onLeave }: { onClose(): void; onRestart?(): void; onLeave?(): void }) {
  const { t } = useText();
  const s = useSettings();
  const [sure, setSure] = useState(false);
  return (
    <Sheet
      title={t("settings.title")} tone="orange" art={<Icon name="gear" size={52} stroke={1.9} />} onClose={onClose}
      foot={onLeave && (
        <button type="button" onClick={onLeave}>
          <Icon name="home" />
          {t("settings.leave")}
        </button>
      )}
    >
      <div className="rows">
        <Choice
          label={t("settings.lang")} value={s.lang} onChange={(lang) => s.set({ lang })}
          options={[{ value: "cs", text: "Čeština" }, { value: "en", text: "English" }]}
        />
        <Choice
          label={t("settings.units")} value={s.units} onChange={(units) => s.set({ units })}
          options={[{ value: "m", text: t("settings.metres") }, { value: "yd", text: t("settings.yards") }]}
        />
        <Switch
          label={t("settings.sound")} value={s.sound}
          onChange={(v) => {
            s.set({ sound: v });
            sound.tick();
          }}
        />
        <Switch label={t("settings.gimme")} note={t("settings.gimmeNote")} value={s.gimme} onChange={(gimme) => s.set({ gimme })} />
        {onRestart && (
          <div className="row">
            <span className="row-text">
              <strong>{t("settings.round")}</strong>
              <small>{t("settings.leaveNote")}</small>
            </span>
            <button type="button" className={sure ? "btn small danger" : "btn small plain"} onClick={() => (sure ? onRestart() : setSure(true))}>
              {t(sure ? "settings.restartSure" : "settings.restart")}
            </button>
          </div>
        )}
        <section className="row about">
          <h3>{t("settings.data")}</h3>
          <p>{t("settings.dataText")}</p>
          <Credit />
        </section>
      </div>
    </Sheet>
  );
}

export function Credit({ className }: { className?: string }) {
  const { t } = useText();
  return (
    <a className={`credit ${className ?? ""}`} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
      {t("credit")}
    </a>
  );
}
