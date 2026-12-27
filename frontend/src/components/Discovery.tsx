"use client";

import React, { useContext, useEffect, useState } from "react";
import { Heart, Shuffle } from "lucide-react";
import { Dish, Restaurant, formatRupees } from "@/lib/api";

type Saved = { id: string; name: string; restaurant: string };
type Data = { saved: Saved[]; recent: string[] };
const empty: Data = { saved: [], recent: [] };

function read(key: string): Data {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    if (Array.isArray(value?.saved) && Array.isArray(value?.recent)) {
      return {
        saved: value.saved.filter((s: Saved) => s && typeof s.id === "string" &&
          typeof s.name === "string" && typeof s.restaurant === "string"),
        recent: value.recent.filter((q: unknown) => typeof q === "string").slice(0, 5),
      };
    }
  } catch { /* Storage can be disabled or contain invalid JSON. */ }
  return empty;
}

export function useDiscovery(user?: string) {
  const key = user ? "tg_discover_v1:" + user : "";
  const [state, setState] = useState({ key: "", data: empty });
  useEffect(() => {
    setState({ key, data: key ? read(key) : empty });
  }, [key]);
  const ready = !!key && key === state.key;
  const data = ready ? state.data : empty;
  function update(change: Partial<Data>) {
    if (!ready) return;
    const next = { ...data, ...change };
    setState({ key, data: next });
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch { /* Keep the current session usable even when storage is full. */ }
  }
  function remember(input: string) {
    const query = input.trim();
    if (!query || query.length > 100 || data.recent[0] === query) return;
    update({ recent: [query, ...data.recent.filter(q => q.toLowerCase() !== query.toLowerCase())].slice(0, 5) });
  }
  return { ...data, ready, update, remember };
}

export const Discovery = React.createContext<ReturnType<typeof useDiscovery> | null>(null);

export function SaveHeart({ item }: { item: Restaurant | Dish | Saved }) {
  const store = useContext(Discovery);
  if (!store?.ready) return null;
  const { saved, update } = store;
  const restaurant = "restaurant_id" in item ? item.restaurant_id :
    "restaurant" in item ? item.restaurant : item.id;
  const active = saved.some(s => s.id === item.id);
  const label = active ? "Remove " + item.name + " from favourites" : "Save " + item.name + " to favourites";
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={active}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/75 text-white hover:text-rose-300"
      onClick={event => {
        event.stopPropagation();
        update({ saved: active ? saved.filter(s => s.id !== item.id) :
          [{ id: item.id, name: item.name, restaurant }, ...saved] });
      }}>
      <Heart size={16} className={active ? "fill-rose-400 text-rose-400" : ""} />
    </button>
  );
}

export function Favourites({ restaurants, open }: { restaurants: Restaurant[]; open: (r: Restaurant) => void }) {
  const store = useContext(Discovery);
  if (!store?.ready) return null;
  return (
    <details className="tg-card rounded-2xl p-4 text-sm text-text-primary">
      <summary className="cursor-pointer font-semibold">Favourites ({store.saved.length})</summary>
      {!store.saved.length && <p className="mt-2 text-text-secondary">Tap a heart to save a restaurant or dish on this browser.</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        {store.saved.map(item => {
          const r = restaurants.find(r => r.id === item.restaurant);
          return <div key={item.id} className="mt-2 flex items-center gap-3">
            <SaveHeart item={item} />
            <button disabled={!r} onClick={() => r && open(r)} className="text-left enabled:hover:underline">
              {item.name}
              <span className="block text-xs text-text-secondary">
                {r ? "View menu · " + r.name : "Outside current restaurant filters"}
              </span>
            </button>
          </div>;
        })}
      </div>
    </details>
  );
}

const moods = [
  { label: "Feeling cosy", match: (d: Dish) => d.spice_level <= 2, reason: "Mild spice" },
  { label: "Feeling bold", match: (d: Dish) => d.spice_level >= 4, reason: "Extra spicy" },
  { label: "In a hurry", match: (d: Dish) => d.prep_minutes <= 20, reason: "Ready in 20 min or less" },
];

export function MenuPicks({ dishes, budget }: { dishes: Dish[]; budget?: number | null }) {
  const [pick, setPick] = useState<{ dish?: Dish; reason: string }>();
  const options = dishes.filter(d => !budget || d.price_paise <= budget);
  function choose(mood?: typeof moods[number]) {
    const pool = mood ? options.filter(mood.match) : options;
    const choices = pool.length > 1 ? pool.filter(d => d !== pick?.dish) : pool;
    setPick({ dish: choices[Math.floor(Math.random() * choices.length)], reason: mood?.reason || "Genie’s pick" });
  }
  if (!dishes.length) return null;
  return <div className="space-y-2 text-xs">
    <div className="flex flex-wrap items-center gap-2">
      <button onClick={() => choose()} className="tg-chip-active inline-flex items-center gap-2 rounded-full px-4 py-2 font-semibold">
        <Shuffle size={14} /> Surprise me
      </button>
      {moods.map(m => <button key={m.label} onClick={() => choose(m)}
        className="tg-chip-inactive rounded-full px-3 py-2 font-semibold">{m.label}</button>)}
    </div>
    <div role="status">
      {pick && (pick.dish && options.includes(pick.dish) ?
        <a className="inline-block rounded-xl bg-elevated px-3 py-2 hover:underline" href={"#dish-" + pick.dish.id}>
          {pick.reason} · <strong>{pick.dish.name}</strong> · {formatRupees(pick.dish.price_paise)} · View dish ↓
        </a> : "No match in this menu with your filters and budget. Try another mood or restaurant.")}
    </div>
  </div>;
}

export function Celebration() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(false), 2200);
    return () => clearTimeout(timer);
  }, []);
  if (!visible) return null;
  return <div aria-hidden className="pointer-events-none fixed inset-0 z-[200] overflow-hidden motion-reduce:hidden">
    {Array.from({ length: 42 }, (_, i) => <i key={i} className="tg-confetti absolute -top-4 h-3 w-2 rounded-sm"
      style={{ left: (i * 37 % 100) + "%", background: ["#fb7185", "#fbbf24", "#34d399", "#a78bfa"][i % 4],
        animationDelay: (i * 79 % 500) + "ms" }} />)}
  </div>;
}
