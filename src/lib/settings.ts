import { create } from "zustand";
import { loadSettings, saveSettings, type Settings } from "./storage";

type Store = Settings & {
  ready: boolean;
  init(): void;
  set(patch: Partial<Settings>): void;
};

export const useSettings = create<Store>((set, get) => ({
  lang: "cs",
  units: "m",
  sound: true,
  gimme: true,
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
    const { lang, units, sound, gimme, tracer, realWeather, daytime, weather } = get();
    saveSettings({ lang, units, sound, gimme, tracer, realWeather, daytime, weather });
  },
}));
