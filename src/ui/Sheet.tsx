"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useText } from "@/i18n";
import { Icon } from "./Icon";

type Props = {
  title: string; onClose(): void; children: ReactNode;
  /** Two parts: a picture at the side, on the other one tabs, whatever they show and buttons. */
  split?: { aside: ReactNode; tabs: ReactNode; shown: string; foot: ReactNode };
};

/** Panel over the game. Uses the native dialog, so focus works by itself. Whoever opens it decides in `onClose` whether it really goes away. */
export function Sheet({ title, onClose, children, split }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useText();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref} className={split ? "sheet split" : "sheet"} aria-label={title}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        // Left to itself the browser closes the panel on a second Escape without asking anybody.
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        // Closed by the browser after all, as the back gesture of a phone may do.
        const d = ref.current;
        if (!d || d.open) return;
        d.showModal();
        onClose();
      }}
      onPointerDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="sheet-body">
        <header className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t("card.close")}>
            <Icon name="close" />
          </button>
        </header>
        {split?.aside}
        {split?.tabs}
        <div className="sheet-scroll" key={split?.shown}>{children}</div>
        {split && <footer className="sheet-foot">{split.foot}</footer>}
      </div>
    </dialog>
  );
}
