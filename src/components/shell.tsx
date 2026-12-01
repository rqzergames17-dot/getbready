"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Home,
  Shirt,
  Plus,
  DollarSign,
  Menu,
  Receipt,
  BarChart3,
  Zap,
  Settings,
  Bell,
  X,
  Puzzle,
} from "lucide-react";

const MAIN = [
  { href: "/", label: "Home", icon: Home },
  { href: "/inventory", label: "Inventory", icon: Shirt },
  { href: "/sales", label: "Sales", icon: DollarSign },
];
const MORE = [
  { href: "/expenses", label: "Expenses", icon: Receipt },
  { href: "/reports", label: "Reports", icon: BarChart3 },
  { href: "/automations", label: "Automations", icon: Zap },
  { href: "/extension", label: "Extension queue", icon: Puzzle },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/settings", label: "Settings", icon: Settings },
];

function isActive(path: string, href: string) {
  return href === "/" ? path === "/" : path.startsWith(href);
}

export function Shell({ children, unread }: { children: React.ReactNode; unread: number }) {
  const path = usePathname();
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <div className="md:flex">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-app p-4 md:flex" style={{ background: "var(--surface)" }}>
        <Link href="/" className="mb-6 flex items-center gap-2 px-2 text-xl font-extrabold tracking-tight">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-crust-500 text-white">B</span>
          GetBready
        </Link>
        <Link href="/new" className="btn btn-primary mb-4">
          <Plus size={18} /> New item
        </Link>
        <nav className="flex flex-col gap-1">
          {[...MAIN, ...MORE].map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
                isActive(path, href) ? "bg-crust-100 text-crust-800 dark:bg-crust-900/40 dark:text-crust-200" : "hover:bg-[var(--surface-2)]"
              }`}
            >
              <Icon size={18} />
              {label}
              {href === "/notifications" && unread > 0 && (
                <span className="ml-auto rounded-full bg-red-600 px-1.5 text-xs text-white">{unread}</span>
              )}
            </Link>
          ))}
        </nav>
      </aside>

      <main className="pb-nav mx-auto w-full max-w-6xl px-4 pt-[max(1rem,env(safe-area-inset-top))] md:px-8 md:pt-8">{children}</main>

      {/* Mobile bottom nav */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-app md:hidden"
        style={{ background: "var(--surface)", paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="grid h-16 grid-cols-5 items-center">
          {MAIN.slice(0, 2).map((n) => (
            <NavBtn key={n.href} {...n} active={isActive(path, n.href)} />
          ))}
          <div className="flex justify-center">
            <Link
              href="/new"
              aria-label="New item"
              className="-mt-7 grid h-16 w-16 place-items-center rounded-full bg-crust-500 text-white shadow-lg shadow-crust-500/40 ring-4 ring-[var(--bg)]"
            >
              <Plus size={30} strokeWidth={2.5} />
            </Link>
          </div>
          <NavBtn {...MAIN[2]} active={isActive(path, MAIN[2].href)} />
          <button onClick={() => setMoreOpen(true)} className="relative flex flex-col items-center gap-0.5 text-[11px] font-medium muted">
            <Menu size={22} />
            More
            {unread > 0 && <span className="absolute right-5 top-0 h-2 w-2 rounded-full bg-red-600" />}
          </button>
        </div>
      </nav>

      {moreOpen && (
        <div className="fixed inset-0 z-50 md:hidden" onClick={() => setMoreOpen(false)}>
          <div className="absolute inset-0 bg-black/40" />
          <div
            className="absolute inset-x-0 bottom-0 rounded-t-3xl p-4"
            style={{ background: "var(--surface)", paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between px-2">
              <span className="font-bold">More</span>
              <button onClick={() => setMoreOpen(false)} className="btn btn-sm" aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {MORE.map(({ href, label, icon: Icon }) => (
                <Link key={href} href={href} onClick={() => setMoreOpen(false)} className="card flex flex-col items-center gap-1 p-4 text-sm font-medium">
                  <Icon size={22} />
                  {label}
                  {href === "/notifications" && unread > 0 && <span className="text-xs text-red-600">{unread} new</span>}
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function NavBtn({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof Home; active: boolean }) {
  return (
    <Link href={href} className={`flex flex-col items-center gap-0.5 text-[11px] font-medium ${active ? "text-crust-600" : "muted"}`}>
      <Icon size={22} />
      {label}
    </Link>
  );
}
