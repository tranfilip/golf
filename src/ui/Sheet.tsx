"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useText } from "@/i18n";
import { Icon } from "./Icon";

type Props = {
  title: string; onClose(): void; children: ReactNode;
  /** A tap next to the panel does not close it, there is something to lose. */
  firm?: boolean;
  /** Two parts: a picture at the side, on the other one tabs, whatever they show and buttons. */
  split?: { aside: ReactNode; tabs: ReactNode; shown: string; foot: ReactNode };
};

/** Panel over the game. Uses the native dialog, so focus and Escape work by themselves. */
export function Sheet({ title, onClose, children, firm = false, split }: Props) {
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
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => e.target === ref.current && !firm && onClose()}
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
