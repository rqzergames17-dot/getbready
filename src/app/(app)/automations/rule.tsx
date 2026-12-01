"use client";
import { useState, useTransition } from "react";
import { Play } from "lucide-react";
import type { AutomationConfig } from "@/db/schema";
import { runRuleNowAction, toggleRuleAction, updateRuleAction } from "../actions";

type Rule = { id: string; type: string; name: string; enabled: boolean; marketplaces: string[]; config: AutomationConfig; lastRunAt: string | null };

const FIELDS: Record<string, Array<{ key: keyof AutomationConfig; label: string }>> = {
  relist_stale: [
    { key: "minDaysListed", label: "Listed at least (days)" },
    { key: "maxLikes", label: "With at most (likes)" },
    { key: "intervalHours", label: "Check every (hours)" },
  ],
  price_drop: [
    { key: "minDaysListed", label: "Listed at least (days)" },
    { key: "dropPercent", label: "Drop by (%)" },
  ],
  scheduled_drop: [],
  share_closet: [{ key: "intervalHours", label: "Every (hours)" }],
  offer_to_likers: [
    { key: "offerPercent", label: "Offer discount (%)" },
    { key: "minDaysListed", label: "After (days)" },
  ],
};

export function RuleCard({ rule, description, markets }: { rule: Rule; description: string; markets: Array<{ id: string; name: string }> }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const fields = FIELDS[rule.type] ?? [];
  const demo = rule.type === "share_closet" || rule.type === "offer_to_likers";

  return (
    <div className="card p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-bold">
            {rule.name} {demo && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">DEMO</span>}
          </h3>
          <p className="muted mt-1 text-sm">{description}</p>
          <p className="muted mt-1 text-xs">Last run: {rule.lastRunAt ? new Date(rule.lastRunAt).toLocaleString() : "never"}</p>
        </div>
        <label className="relative inline-flex cursor-pointer items-center">
          <input
            type="checkbox"
            className="peer sr-only"
            checked={rule.enabled}
            disabled={pending}
            onChange={(e) => start(() => toggleRuleAction(rule.id, e.target.checked))}
            aria-label={`Turn ${rule.name} ${rule.enabled ? "off" : "on"}`}
          />
          <span className="h-7 w-12 rounded-full bg-stone-300 transition peer-checked:bg-crust-500 dark:bg-stone-600" />
          <span className="absolute left-1 top-1 h-5 w-5 rounded-full bg-white transition peer-checked:translate-x-5" />
        </label>
      </div>
      {(fields.length > 0 || rule.type !== "scheduled_drop") && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold">Settings</summary>
          <form action={(fd) => start(() => updateRuleAction(rule.id, fd))} className="mt-3 flex flex-col gap-3">
            {fields.length > 0 && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {fields.map((f) => (
                  <div key={f.key}>
                    <label className="label">{f.label}</label>
                    <input name={f.key} className="input" inputMode="numeric" defaultValue={rule.config[f.key] ?? ""} />
                  </div>
                ))}
              </div>
            )}
            {rule.type !== "scheduled_drop" && (
              <div className="flex flex-wrap gap-2">
                {markets.map((m) => (
                  <label key={m.id} className="flex items-center gap-1.5 rounded-lg border border-app px-2 py-1 text-sm">
                    <input type="checkbox" name="marketplaces" value={m.id} defaultChecked={rule.marketplaces.includes(m.id)} />
                    {m.name}
                  </label>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <button className="btn btn-sm btn-primary" disabled={pending}>Save</button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={pending}
                onClick={() => start(async () => setMsg((await runRuleNowAction(rule.id)) || "Ran: nothing needed doing"))}
              >
                <Play size={14} /> Run now
              </button>
            </div>
          </form>
        </details>
      )}
      {msg && <p className="mt-2 text-sm">{msg}</p>}
    </div>
  );
}
