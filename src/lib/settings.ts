import { create } from "zustand";
import { loadSettings, saveSettings, VOLUMES, type Settings } from "./storage";

type Store = Settings & {
  ready: boolean;
  init(): void;
  set(patch: Partial<Settings>): void;
};

export const useSettings = create<Store>((set, get) => ({
  lang: "cs",
  units: "m",
  volumes: VOLUMES,
  gimme: true,
  skipMoves: false,
  tracer: true,
  realWeather: true,
  daytime: "day",
  weather: "clear",
  ready: false,
  init() {
    if (!get().ready) set({ ...loadSettings(), ready: true });
  },
  set(patch) {
    set(patch);
    const { lang, units, volumes, gimme, skipMoves, tracer, realWeather, daytime, weather } = get();
    saveSettings({ lang, units, volumes, gimme, skipMoves, tracer, realWeather, daytime, weather });
  },
}));
