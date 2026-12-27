"use client";

import React from "react";
import { SaveHeart } from "./Discovery";
import Image from "next/image";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowLeft, MapPin, ShieldAlert, Star } from "lucide-react";
import { Dish, formatRupees, Restaurant } from "@/lib/api";
import { getCuisineImage, getDishImage } from "@/lib/images";
import { DietSymbol, JainMark, SpiceIndicator } from "./FoodIcons";

export function RestaurantDetail({
  restaurant,
  dishes,
  darkMode,
  onBack,
  onAddDish,
  addedDishId,
}: {
  restaurant: Restaurant;
  dishes: Dish[];
  darkMode: boolean;
  onBack: () => void;
  onAddDish: (dishId: string) => void;
  addedDishId: string | null;
}) {
  const reduced = useReducedMotion();
  const card = darkMode
    ? "bg-obsidian-850 border-obsidian-700 text-slate-100"
    : "bg-white border-slate-200 text-slate-900";
  const muted = darkMode ? "text-slate-400" : "text-slate-500";

  const sections = [
    { key: "veg", title: "Vegetarian", items: dishes.filter((d) => d.veg_type === "veg") },
    { key: "egg", title: "Eggetarian", items: dishes.filter((d) => d.veg_type === "egg") },
    { key: "nonveg", title: "Non-Vegetarian", items: dishes.filter((d) => d.veg_type === "nonveg") },
  ].filter((s) => s.items.length > 0);

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="space-y-6"
    >
      <button
        onClick={onBack}
        className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition hover:border-crimson-500 ${card}`}
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Discover
      </button>

      {/* Cover Image Hero */}
      <div className="relative h-56 w-full overflow-hidden rounded-3xl border border-border-subtle md:h-72">
        <Image
          src={getCuisineImage(restaurant.cuisine)}
          alt={`${restaurant.name} cover`}
          fill
          sizes="(max-width: 1280px) 100vw, 1200px"
          className="object-cover"
          priority
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0F0F10]/90 via-[#0F0F10]/45 to-transparent" />
        <div className="absolute right-3 top-3 z-10"><SaveHeart item={restaurant} /></div>
        <div className="absolute bottom-0 left-0 right-0 flex flex-wrap items-end justify-between gap-4 p-6" style={{ color: "#F4F4F5" }}>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className="tg-btn-primary rounded-full px-2.5 py-0.5">{restaurant.cuisine}</span>
              <span className="rounded-full bg-[#0F0F10]/75 px-2.5 py-0.5 text-[#F4F4F5]">
                <span className="mr-1 inline-block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: restaurant.is_open ? "var(--status-ok)" : "var(--danger)" }} />
                {restaurant.is_open ? "Open now" : "Closed"}
              </span>
              {restaurant.injection_blocked && (
                <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5" style={{ backgroundColor: "var(--danger)", color: "#1A0F05" }}>
                  <ShieldAlert className="h-3 w-3" /> Untrusted text blocked
                </span>
              )}
            </div>
            <h1 className="mt-2 text-3xl font-semibold md:text-4xl" style={{ color: "#F4F4F5" }}>{restaurant.name}</h1>
            <p className="mt-1 flex items-center gap-2 text-xs" style={{ color: "#D4D4D8" }}>
              <MapPin className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
              {restaurant.city} · {"₹".repeat(restaurant.price_band)} · {restaurant.open_hours}
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-xl bg-[#0F0F10]/80 px-3 py-1.5 text-sm font-semibold text-[#F4F4F5] backdrop-blur">
            <Star className="h-4 w-4" style={{ color: "var(--status-ok)", fill: "var(--status-ok)" }} />
            {restaurant.rating}
          </div>
        </div>
      </div>

      {/* Grouped Menu Sections */}
      {sections.length === 0 ? (
        <div className={`rounded-2xl border p-12 text-center text-sm ${card} ${muted}`}>
          No dishes match your active diet, spice, or allergen filters.
        </div>
      ) : (
        sections.map((section) => (
          <section key={section.key} className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="h-px w-8 bg-crimson-500" />
              <h2 className="font-serif text-2xl font-bold">
                {section.title} <span className={`font-sans text-sm font-normal ${muted}`}>({section.items.length})</span>
              </h2>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {section.items.map((d) => {
                const pulsed = addedDishId === d.id;
                return (
                  <motion.div
                    key={d.id}
                    whileHover={reduced ? undefined : { y: -4 }}
                    className={`overflow-hidden rounded-2xl border transition hover:border-crimson-500/60 ${card}`}
                  >
                    <div className="relative h-36 w-full overflow-hidden">
                      <Image
                        src={getDishImage(d.name, restaurant.cuisine)}
                        alt={d.name}
                        fill
                        sizes="(max-width: 768px) 100vw, 400px"
                        className="object-cover"
                      />
                      <div className="absolute right-2 top-2"><SaveHeart item={d} /></div>
                      <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5 rounded-lg bg-obsidian-950/75 px-2 py-1 backdrop-blur">
                        <DietSymbol vegType={d.veg_type} size={13} />
                        {d.jain_friendly && <JainMark size={12} />}
                      </div>
                    </div>
                    <div className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-base font-semibold leading-snug" style={{ color: "var(--text-primary)" }}>{d.name}</h3>
                        <span className="text-sm font-semibold shrink-0" style={{ color: "var(--text-primary)" }}>
                          {formatRupees(d.price_paise)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs" style={{ color: "var(--text-secondary)" }}>
                        <span>★ {d.rating}</span>
                        <span>· {d.prep_minutes}m</span>
                        <SpiceIndicator level={d.spice_level} />
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {d.allergens.length === 0 ? (
                          <span className="tg-badge-mono px-2 py-0.5 text-[10px]">
                            No listed allergens
                          </span>
                        ) : (
                          d.allergens.map((a) => (
                            <span key={a} className="tg-badge-mono px-2 py-0.5 text-[10px]">
                              Contains: {a}
                            </span>
                          ))
                        )}
                      </div>
                      <button
                        onClick={() => onAddDish(d.id)}
                        className={`mt-2 w-full rounded-lg py-2 text-xs font-semibold transition ${
                          pulsed ? "bg-status-ok text-base" : "tg-btn-primary"
                        }`}
                      >
                        {pulsed ? "✓ Added!" : "+ Add to cart"}
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </section>
        ))
      )}
    </motion.div>
  );
}
