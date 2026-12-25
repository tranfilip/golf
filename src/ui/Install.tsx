"use client";

import { useText, type Key } from "@/i18n";
import { Icon, type IconName } from "./Icon";
import { Sheet } from "./Sheet";

const STEPS: { icon: IconName; text: Key }[] = [
  { icon: "share", text: "install.share" },
  { icon: "add", text: "install.add" },
  { icon: "flag", text: "install.done" },
];

/** On an iPhone nobody but the player can put the game on the home screen, so it only says how. */
export function Install({ onClose }: { onClose(): void }) {
  const { t } = useText();
  return (
    <Sheet title={t("settings.install")} onClose={onClose}>
      <ol className="install">
        {STEPS.map(({ icon, text }) => (
          <li key={icon}>
            <span><Icon name={icon} size={28} /></span>
            <p>{t(text)}</p>
          </li>
        ))}
      </ol>
      <button type="button" className="btn wide" onClick={onClose}>{t("install.ok")}</button>
    </Sheet>
  );
}
