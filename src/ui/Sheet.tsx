"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useText } from "@/i18n";
import { Icon } from "./Icon";

type Props = {
  title: string; onClose(): void; children: ReactNode;
  /** A panel that is needed during the game stands on the page all the time, closed. Then nothing has to be put together when it opens. */
  open?: boolean;
  /** Two parts: a picture at the side, on the other one tabs, whatever they show and buttons. */
  split?: { aside: ReactNode; tabs: ReactNode; shown: string; foot: ReactNode };
  /** Several pages with tabs above them. The panel keeps its size, whatever they show. */
  book?: { tabs: ReactNode; shown: string };
};

/** The panel gets the focus itself. Left alone the browser would give it to the first button, which is the cross. Tab goes on to that one. */
function show(d: HTMLDialogElement): void {
  d.showModal();
  d.focus({ preventScroll: true });
}

/** Panel over the game. Uses the native dialog, so focus works by itself. Whoever opens it decides in `onClose` whether it really goes away. */
export function Sheet({ title, onClose, children, split, book, open = true }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useText();
  useEffect(() => {
    const d = ref.current;
    if (!open || !d) return;
    if (!d.open) show(d);
    return () => d.close();
  }, [open]);
  const shown = useRef(open);
  useEffect(() => void (shown.current = open), [open]);
  return (
    <dialog
      ref={ref} tabIndex={-1} className={split ? "sheet split" : book ? "sheet book" : "sheet"} aria-label={title}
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
        if (!d || d.open || !shown.current) return;
        show(d);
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
        {split?.tabs ?? book?.tabs}
        <div className="sheet-scroll" key={split?.shown ?? book?.shown}>{children}</div>
        {split && <footer className="sheet-foot">{split.foot}</footer>}
      </div>
    </dialog>
  );
}
