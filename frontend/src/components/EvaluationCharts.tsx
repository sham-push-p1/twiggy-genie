"use client";

import { useState } from "react";
import type { EvalRunResponse } from "@/lib/api";

export function EvaluationCharts({ report }: { report: EvalRunResponse }) {
  const [selected, setSelected] = useState<number>();
  const [mode, setMode] = useState<"latency_ms" | "tool_calls">("latency_ms");
  const rows = report.results;
  if (!rows.length) return null;
  const current = rows.find(r => r.id === selected) || rows.reduce((a,b) => a[mode] > b[mode] ? a : b);
  const maximum = Math.max(1, ...rows.map(row => row[mode]));
  const groups = new Map<string, number>();
  for (const row of rows) groups.set(row.agent_status, (groups.get(row.agent_status) || 0) + 1);
  const colors = ["#0d9488", "#e87932", "#8b79d7", "#5995cc"];
  return <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
    <section className="tg-card min-w-0 rounded-2xl p-5 space-y-4">
      <h3 className="font-semibold">How Genie responded</h3>
      <div className="h-3 rounded-full overflow-hidden flex" aria-hidden>
        {Array.from(groups).map(([name,count],i) => <span key={name} style={{ width: count / rows.length * 100 + "%", background: colors[i%4] }} />)}
      </div>
      {Array.from(groups).map(([name,count],i) => <div key={name} className="flex gap-2 items-center text-sm">
        <span className="h-2.5 w-2.5 rounded-full" style={{ background: colors[i%4] }}/>
        <span className="flex-1 capitalize">{name.replaceAll("_"," ")}</span>
        <strong>{count}</strong><span className="w-14 text-right text-xs">{(100*count/rows.length).toFixed(1)}%</span>
      </div>)}
      <p className="text-xs text-text-secondary">A safe refusal or clarification can pass when the scenario allows it.</p>
    </section>
    <section className="tg-card min-w-0 rounded-2xl p-5 lg:col-span-2 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Performance by scenario</h3>
        <div className="flex text-xs gap-1">{(["latency_ms","tool_calls"] as const).map(key =>
          <button key={key} aria-pressed={mode===key} className={(mode===key?"tg-chip-active":"tg-chip-inactive")+" rounded-full px-3 py-1.5"}
            onClick={()=>{ setMode(key); setSelected(undefined); }}>{key==="latency_ms"?"Latency":"Tool calls"}</button>)}</div>
      </div>
      <div className="overflow-x-auto">
        <div className="flex h-28 items-end gap-1 border-b border-border-subtle" style={{minWidth: rows.length*11}}>
          {rows.map(row => {
            const label = "#" + row.id + " · " + row[mode] + (mode==="latency_ms"?" ms":" calls") + (row.passed?" · Pass":" · Fail");
            return <button key={row.id} title={label} aria-label={label} aria-pressed={row===current}
              className="flex-1 rounded-t-sm hover:opacity-100 focus-visible:outline-offset-2"
              style={{height: Math.max(4,100*row[mode]/maximum)+"%",background:row.passed?"#0d9488":"#e11d48",opacity:row===current?1:0.55}}
              onMouseEnter={()=>setSelected(row.id)} onFocus={()=>setSelected(row.id)} onClick={()=>setSelected(row.id)}/>;
          })}
        </div>
      </div>
      <div className="text-xs space-y-1" aria-live="polite">
        <strong>#{current.id} · {current.passed?"Pass":"Fail"} · {current.latency_ms} ms · {current.tool_calls} calls · {current.constraint_violations} violations</strong>
        <p className="text-text-secondary">{current.text}</p>
      </div>
    </section>
  </div>;
}
