"use client";
import { useTransition } from "react";
import { Truck, Check } from "lucide-react";
import { setShipStatusAction } from "@/app/(app)/actions";

export function ShipButton({ saleId, status }: { saleId: string; status: string }) {
  const [pending, start] = useTransition();
  const next = status === "pending" ? "shipped" : status === "shipped" ? "delivered" : null;
  if (!next) return <span className="text-xs font-semibold text-emerald-600">Delivered</span>;
  return (
    <button
      className="btn btn-sm"
      disabled={pending}
      onClick={() => start(() => setShipStatusAction(saleId, next))}
      aria-label={`Mark ${next}`}
    >
      {next === "shipped" ? <Truck size={16} /> : <Check size={16} />}
      {pending ? "…" : next === "shipped" ? "Shipped" : "Delivered"}
    </button>
  );
}
