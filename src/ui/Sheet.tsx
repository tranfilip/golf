"use client";

import { useEffect, useRef } from "react";
import { useText } from "@/i18n";
import { Icon } from "./Icon";
import { Panel, type PanelProps } from "./Panel";

/** Panel over the game. Uses the native dialog, so focus and Escape work by themselves. */
export function Sheet({ onClose, ...panel }: Omit<PanelProps, "corner"> & { onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useText();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref} className="sheet" aria-label={panel.title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => e.target === ref.current && onClose()}
    >
      <Panel
        {...panel}
        corner={
          <button type="button" className="close-btn" onClick={onClose} aria-label={t("card.close")}>
            <Icon name="close" size={30} stroke={4} />
          </button>
        }
      />
    </dialog>
  );
}
