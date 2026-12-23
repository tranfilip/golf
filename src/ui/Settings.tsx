"use client";

import { useState } from "react";
import { sound } from "@/game/sound";
import { useText } from "@/i18n";
import { useSettings } from "@/lib/settings";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";

function Choice<T extends string | boolean>({ label, note, value, options, onChange }: {
  label: string; note?: string; value: T; options: { value: T; text: string }[]; onChange(v: T): void;
}) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div className="choice-row">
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

export function Settings({ onClose, onRestart, onLeave }: { onClose(): void; onRestart?(): void; onLeave?(): void }) {
  const { t } = useText();
  const s = useSettings();
  const [sure, setSure] = useState(false);
  return (
    <Sheet title={t("settings.title")} onClose={onClose}>
      <Choice
        label={t("settings.lang")} value={s.lang} onChange={(lang) => s.set({ lang })}
        options={[{ value: "cs", text: "Čeština" }, { value: "en", text: "English" }]}
      />
      <Choice
        label={t("settings.units")} value={s.units} onChange={(units) => s.set({ units })}
        options={[{ value: "m", text: t("settings.metres") }, { value: "yd", text: t("settings.yards") }]}
      />
      <Choice
        label={t("settings.sound")} value={s.sound}
        onChange={(v) => {
          s.set({ sound: v });
          sound.tick();
        }}
        options={[{ value: true, text: t("settings.on") }, { value: false, text: t("settings.off") }]}
      />
      <Choice
        label={t("settings.gimme")} note={t("settings.gimmeNote")} value={s.gimme} onChange={(gimme) => s.set({ gimme })}
        options={[{ value: true, text: t("settings.on") }, { value: false, text: t("settings.off") }]}
      />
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
      <section className="about">
        <h3>{t("settings.data")}</h3>
        <p>{t("settings.dataText")}</p>
        <Credit />
      </section>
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
