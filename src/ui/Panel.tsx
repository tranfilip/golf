import type { ReactNode } from "react";

export type Tone = "orange" | "cyan";
export type PanelProps = {
  title: string;
  sub?: string;
  /** Icon or picture above the title. */
  art: ReactNode;
  tone: Tone;
  /** Button in the strip under the coloured part. */
  foot?: ReactNode;
  /** Whatever belongs into the corner. */
  corner?: ReactNode;
  children: ReactNode;
};

/** Window of two parts: a coloured one that says what it is, and a light one with the content. */
export function Panel({ title, sub, art, tone, foot, corner, children }: PanelProps) {
  return (
    <div className={`panel ${tone} ${foot ? "footed" : ""}`}>
      <header className="panel-side">
        <div className="panel-art">{art}</div>
        <div>
          <h2>{title}</h2>
          {sub && <p>{sub}</p>}
        </div>
      </header>
      <div className="panel-main">{children}</div>
      {foot && <div className="panel-foot">{foot}</div>}
      {corner}
    </div>
  );
}
