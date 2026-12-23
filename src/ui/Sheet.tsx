"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useText } from "@/i18n";
import { Icon } from "./Icon";

/** Panel over the game. Uses the native dialog, so focus and Escape work by themselves. */
export function Sheet({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useText();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref} className="sheet" aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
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
        <div className="sheet-scroll">{children}</div>
      </div>
    </dialog>
  );
}
