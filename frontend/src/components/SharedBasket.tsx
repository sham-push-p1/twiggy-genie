"use client";
import { useEffect, useState } from "react";
import { CartView, Dish, Restaurant, formatRupees, request } from "@/lib/api";

type Basket = { host: boolean; restaurant: string; menu: Dish[]; items: Pick<Dish,"name"|"id"|"price_paise">[]; expires: string };

export function invitedBasket() {
  return /^#group=([0-9a-f-]{36})$/i.exec(location.hash)?.[1] || "";
}

export function SharedBasket({ token, restaurants, onCart }: {
  token: string; restaurants: Restaurant[]; onCart: (cart: CartView) => void;
}) {
  const [id, setId] = useState("");
  const [basket, setBasket] = useState<Basket>();
  const [restaurant, setRestaurant] = useState("");
  const [dish, setDish] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const path = "/groups/" + id;
  const url = id ? location.origin + location.pathname + "#group=" + id : "";
  const rid = restaurants.find(r => r.id === restaurant)?.id || restaurants[0]?.id;
  useEffect(() => { setId(invitedBasket()); }, []);
  useEffect(() => {
    if (!id) return;
    let active = true;
    async function refresh() {
      try {
        const data = await request<Basket>(path, {}, token);
        if (active) setBasket(data);
      } catch (e) { if (active) setError((e as Error).message); }
    }
    refresh();
    const timer = setInterval(refresh, 6000);
    return () => { active = false; clearInterval(timer); };
  }, [id, path, token]);
  function leave() {
    history.replaceState(null, "", location.pathname);
    setId(""); setBasket(undefined); setDish(""); setError(""); setCopied(false);
  }
  async function act(action: "create" | "add" | "accept" | "close") {
    setBusy(true); setError("");
    try {
      const endpoint = action === "create" ? "/groups/new/" + rid : action === "add"
        ? path + "/items/" + dish : path + "/finish/" + action + "?count=" + basket?.items.length;
      const result = await request<{ id?: string; cart?: CartView }>(endpoint, { method: "POST" }, token);
      if (result.id) {
        history.replaceState(null, "", "#group=" + result.id);
        setId(result.id);
      } else if (action === "add") {
        setBasket(await request<Basket>(path, {}, token));
      } else {
        leave();
        if (result.cart) onCart(result.cart);
      }
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  const control = "rounded-xl bg-elevated text-text-primary border border-border-subtle px-3 py-2 max-w-full";
  const button = "tg-btn-primary rounded-xl px-4 py-2 disabled:opacity-50";
  return <section className="tg-card rounded-2xl p-5 space-y-3 text-sm lg:col-span-12">
    <h2 className="font-serif text-xl font-bold">Shared basket {basket && " · " + basket.restaurant}</h2>
    <p>Share a two-hour link with signed-in friends. Anyone with the link can see and add dishes. Only the host can move them into checkout.</p>
    {!id ? <div className="flex flex-wrap gap-2">
      <select aria-label="Group restaurant" className={control} value={rid || ""} onChange={e => setRestaurant(e.target.value)}>
        {restaurants.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
      <button className={button} disabled={busy || !rid} onClick={() => act("create")}>Create invite</button>
    </div> : <>
      <div className="flex flex-wrap gap-2">
        <input aria-label="Invitation link" readOnly className={control+" flex-1"} value={url} onFocus={e=>e.target.select()} />
        <button className={control} onClick={async () => {
          try { await navigator.clipboard.writeText(url); setCopied(true); }
          catch { setError("Select and copy the invitation link above."); }
        }}>{copied ? "Copied" : "Copy link"}</button>
        <button onClick={leave}>Leave</button>
      </div>
      {basket && <>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Group dish" className={control} value={dish} onChange={e => setDish(e.target.value)}>
            <option value="">Choose a dish</option>
            {basket.menu.map(d => <option key={d.id} value={d.id}>{d.name} · {formatRupees(d.price_paise)}</option>)}
          </select>
          <button disabled={busy || !dish} className={button} onClick={() => act("add")}>Add to shared basket</button>
        </div>
        <ul>{basket.items.map((d,i) => <li key={i}>{d.name} · {formatRupees(d.price_paise)}</li>)}</ul>
        <div>Subtotal {formatRupees(basket.items.reduce((sum,d) => sum+d.price_paise,0))} · Expires {new Date(basket.expires).toLocaleTimeString()}</div>
        {basket.host && <div className="flex flex-wrap gap-3">
          <button disabled={busy || !basket.items.length} className={button} onClick={() => act("accept")}>Move to my cart</button>
          <button disabled={busy} onClick={() => act("close")}>Close invite</button>
        </div>}
      </>}
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
