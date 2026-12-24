"use client";

import dynamic from "next/dynamic";
import { useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { BODIES, capOf, CAPPED, change, COATS, COVERS, DYES, HAIR_DYES, HAIRS, isOpen, sameOutfit, SKINS, WEAR, type Cap, type CappedClub, type CoatId, type DyeId, type Entry, type HairDyeId, type Outfit, type SkinId, type Slot, type Thing, type ThingId } from "@/game/outfit";
import { useText, type Key } from "@/i18n";
import { useWardrobe } from "@/lib/wardrobe";
import { hasWebGL } from "@/lib/webgl";
import type { View } from "@/scene/Fitting";
import { Icon, type IconName } from "./Icon";
import { Sheet } from "./Sheet";

const Fitting = dynamic(() => import("@/scene/Fitting").then((m) => m.Fitting), { ssr: false });

const TABS: { id: View; icon: IconName }[] = [
  { id: "body", icon: "person" }, { id: "hair", icon: "comb" }, { id: "head", icon: "cap" }, { id: "top", icon: "shirt" },
  { id: "bottom", icon: "trousers" }, { id: "shoes", icon: "shoe" }, { id: "glove", icon: "glove" }, { id: "covers", icon: "headcover" }, { id: "gear", icon: "cart" },
];

const keys = <K extends string>(all: Record<K, unknown>) => Object.keys(all) as K[];
/** Things of one kind next to each other. Those that are still locked can be seen, but not chosen. */
function Things<K extends string>({ label, all, value, name, onChange }: { label: string; all: Record<K, Entry>; value: K; name(id: K): string; onChange(id: K): void }) {
  const ids = keys(all);
  const earned = useWardrobe((s) => s.earned);
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div className={ids.length > 2 ? "choice-row things" : "choice-row"}>
        {ids.map((id) => (
          <button key={id} type="button" aria-pressed={id === value} disabled={!isOpen(all[id], earned)} onClick={() => onChange(id)}>
            {name(id)}
            {!isOpen(all[id], earned) && <Icon name="lock" size={16} />}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Dyes<K extends string>({ label, ids, value, all, name, onChange }: {
  label: string; ids: readonly K[]; value: K; all: Record<K, Entry & { base: string; second?: string }>; name(id: K): string; onChange(id: K): void;
}) {
  const earned = useWardrobe((s) => s.earned);
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div className="choice-row dyes">
        {ids.map((id) => (
          <button
            key={id} type="button" aria-pressed={id === value} aria-label={name(id)} title={name(id)} disabled={!isOpen(all[id], earned)}
            style={{ "--dye": all[id].base, "--dye2": all[id].second } as CSSProperties} className={all[id].second && "two"} onClick={() => onChange(id)}
          >
            {!isOpen(all[id], earned) && <Icon name="lock" size={16} />}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/** A headcover for each of the long clubs, one after the other or the same for all of them at once. */
function Covers({ covers, club, onClub, onChange }: { covers: Outfit["covers"]; club: CappedClub; onClub(club: CappedClub): void; onChange(covers: Outfit["covers"]): void }) {
  const { t } = useText();
  const earned = useWardrobe((s) => s.earned);
  const cap = covers[club];
  const put = (it: Cap) => onChange({ ...covers, [club]: it });
  const same = CAPPED.every((c) => covers[c].id === cap.id && (cap.id === "none" || covers[c].coat === cap.coat));
  return (
    <div className="covers">
      <fieldset className="choice">
        <legend>{t("wardrobe.club")}</legend>
        <div className="choice-row">
          {CAPPED.map((c) => <button key={c} type="button" aria-pressed={c === club} onClick={() => onClub(c)}>{t(`club.${c}`)}</button>)}
        </div>
      </fieldset>
      <Things label={t("wardrobe.cover")} all={COVERS} value={cap.id} name={(id) => t(`cover.${id}`)} onChange={(id) => put(capOf(id, cap.coat, earned))} />
      <div className="covers-end">
        {cap.id !== "none" && <Dyes<CoatId> label={t("wardrobe.coat")} ids={COVERS[cap.id].coats} all={COATS} value={cap.coat} name={(id) => t(`coat.${id}`)} onChange={(coat) => put({ ...cap, coat })} />}
        <div className="choice choice-row">
          <button type="button" disabled={same} onClick={() => onChange(Object.fromEntries(CAPPED.map((c) => [c, cap])) as Outfit["covers"])}>
            {t(cap.id === "none" ? (same ? "wardrobe.allBare" : "wardrobe.noneForAll") : same ? "wardrobe.sameForAll" : "wardrobe.forAll")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Who plays and what he or she wears. Changes show on the golfer at once and count when they are saved. */
export function Wardrobe({ onClose }: { onClose(): void }) {
  const { t } = useText();
  const { outfit, wear } = useWardrobe();
  const [now, setNow] = useState<Outfit>(outfit);
  const [tab, setTab] = useState<View>("body");
  const [club, setClub] = useState<CappedClub>("driver");
  const [turned, setTurned] = useState(false);
  const tabs = useRef<HTMLDivElement>(null);
  const put = (patch: Partial<Outfit>) => setNow((o) => ({ ...o, ...patch }));

  const things = <S extends Slot>(slot: S, label: Key) => (
    <Things<ThingId<S>>
      label={t(label)} all={WEAR[slot] as unknown as Record<ThingId<S>, Entry>} value={now[slot].id as ThingId<S>}
      name={(id) => t(`${slot}.${id}` as Key)} onChange={(id) => put({ [slot]: change(slot, id, now[slot].dye) })}
    />
  );
  const colours = (slot: Slot, label: Key = "wardrobe.colour") => {
    const { dyes } = (WEAR[slot] as Record<string, Thing>)[now[slot].id];
    return dyes.length > 0 && (
      <Dyes<DyeId>
        label={t(label)} ids={dyes} all={DYES} value={now[slot].dye} name={(id) => t(`dye.${id}`)}
        onChange={(dye) => put({ [slot]: { ...now[slot], dye } })}
      />
    );
  };
  const hair = <B extends Outfit["body"]>(body: B) => (
    <Things
      label={t("wardrobe.hair")} all={HAIRS[body] as Record<string, Entry>} value={now.hair[body] as string}
      name={(id) => t(`hair.${id}` as Key)} onChange={(id) => put({ hair: { ...now.hair, [body]: id } })}
    />
  );
  const panels: Record<View, ReactNode> = {
    body: (
      <>
        <Things label={t("wardrobe.body")} all={BODIES} value={now.body} name={(id) => t(`body.${id}`)} onChange={(body) => put({ body })} />
        <Dyes<SkinId> label={t("wardrobe.skin")} ids={keys(SKINS)} all={SKINS} value={now.skin} name={(id) => t(`skin.${id}`)} onChange={(skin) => put({ skin })} />
      </>
    ),
    hair: (
      <>
        {hair(now.body)}
        <Dyes<HairDyeId>
          label={t("wardrobe.hairColour")} ids={keys(HAIR_DYES)} all={HAIR_DYES} value={now.hair.dye} name={(id) => t(`hairDye.${id}`)}
          onChange={(dye) => put({ hair: { ...now.hair, dye } })}
        />
      </>
    ),
    head: <>{things("head", "wardrobe.head")}{colours("head")}</>,
    top: <>{things("top", "wardrobe.top")}{colours("top")}</>,
    bottom: <>{things("bottom", "wardrobe.bottom")}{colours("bottom")}</>,
    shoes: colours("shoes", "wardrobe.shoes"),
    glove: <>{things("glove", "wardrobe.glove")}{colours("glove")}</>,
    covers: <Covers covers={now.covers} club={club} onClub={setClub} onChange={(covers) => put({ covers })} />,
    gear: <>{colours("bag", "wardrobe.bag")}{colours("cart", "wardrobe.cart")}</>,
  };

  const walk = (e: KeyboardEvent) => {
    const at = TABS.findIndex((it) => it.id === tab);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = (to + TABS.length) % TABS.length;
    setTab(TABS[next].id);
    (tabs.current?.children[next] as HTMLElement).focus();
  };
  return (
    <Sheet
      title={t("wardrobe.title")} onClose={onClose} firm={!sameOutfit(now, outfit)}
      split={{
        shown: tab,
        aside: (
          <div className="fitting">
            {hasWebGL() ? <Fitting outfit={now} view={tab} club={club} label={t(tab === "covers" ? "wardrobe.turnBag" : "wardrobe.turn")} onTurn={() => setTurned(true)} /> : <p>{t("error.webgl")}</p>}
            <span className={turned ? "fitting-hint gone" : "fitting-hint"} aria-hidden="true"><Icon name="turn" size={26} /></span>
          </div>
        ),
        tabs: (
          <div className="wardrobe-tabs" role="tablist" aria-label={t("wardrobe.parts")} ref={tabs} onKeyDown={walk}>
            {TABS.map(({ id, icon }) => (
              <button
                key={id} type="button" role="tab" id={`tab-${id}`} aria-controls="wardrobe-panel" aria-selected={id === tab} tabIndex={id === tab ? 0 : -1}
                className="icon-btn" aria-label={t(`wardrobe.${id}`)} title={t(`wardrobe.${id}`)} onClick={() => setTab(id)}
              >
                <Icon name={icon} />
              </button>
            ))}
          </div>
        ),
        foot: (
          <>
            <button type="button" className="btn plain" onClick={onClose}>{t("wardrobe.cancel")}</button>
            <button type="button" className="btn" onClick={() => { wear(now); onClose(); }}>{t("wardrobe.save")}</button>
          </>
        ),
      }}
    >
      <div role="tabpanel" id="wardrobe-panel" aria-labelledby={`tab-${tab}`}>{panels[tab]}</div>
    </Sheet>
  );
}
