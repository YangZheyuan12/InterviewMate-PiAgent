import type { HealthResponse } from "@interview-mate/shared";
import {
  Gauge,
  GraduationCap,
  Library,
  Menu,
  Sparkles,
  Target,
  UserRound,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { apiRequest } from "../api/client";
import { cn } from "../lib/utils";
import { useCandidateStore } from "../stores/candidate-store";
import { Button } from "./ui/button";

const navigation = [
  { to: "/", label: "总览", icon: Gauge, end: true },
  { to: "/profile", label: "求职画像", icon: UserRound },
  { to: "/interviews/new", label: "面试配置", icon: Target },
  { to: "/knowledge", label: "知识库", icon: Library },
  { to: "/learning", label: "学习计划", icon: GraduationCap },
];

export function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [health, setHealth] = useState<"checking" | "online" | "offline">(
    "checking",
  );
  const candidate = useCandidateStore((state) => state.candidate);
  const clearCandidate = useCandidateStore((state) => state.clearCandidate);

  useEffect(() => {
    const controller = new AbortController();
    void apiRequest<HealthResponse>("/api/health", { signal: controller.signal })
      .then(() => setHealth("online"))
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setHealth("offline");
        }
      });
    return () => controller.abort();
  }, []);

  return (
    <div className="min-h-screen bg-[#080c16] text-slate-100">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 border-r border-slate-800 bg-[#0b101d] lg:flex lg:flex-col">
        <Brand />
        <nav className="flex-1 space-y-1 px-3 py-6" aria-label="主导航">
          {navigation.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              {...(item.end === undefined ? {} : { end: item.end })}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-400 transition-colors hover:bg-slate-900 hover:text-slate-100",
                  isActive && "bg-violet-500/10 text-violet-300",
                )
              }
            >
              <item.icon className="size-4" />
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-800 p-4">
          <div className="mb-4 flex items-center gap-2 text-xs text-slate-500">
            <span
              className={cn(
                "size-2 rounded-full bg-amber-400",
                health === "online" && "bg-emerald-400",
                health === "offline" && "bg-rose-400",
              )}
            />
            {health === "online"
              ? "Agent Runtime 在线"
              : health === "offline"
                ? "服务连接失败"
                : "检查服务中"}
          </div>
          {candidate ? (
            <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
              <p className="truncate text-sm font-medium">
                {candidate.displayName ?? candidate.email}
              </p>
              <p className="mt-1 truncate text-xs text-slate-500">{candidate.email}</p>
              <button
                className="mt-3 text-xs font-medium text-slate-500 hover:text-slate-300"
                type="button"
                onClick={clearCandidate}
              >
                切换候选人
              </button>
            </div>
          ) : (
            <p className="text-xs leading-5 text-slate-500">尚未选择候选人</p>
          )}
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-800 bg-[#080c16]/95 px-4 lg:hidden">
        <Brand compact />
        <Button
          variant="ghost"
          size="icon"
          aria-label="打开导航"
          onClick={() => setMenuOpen((value) => !value)}
        >
          {menuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
        </Button>
      </header>
      {menuOpen && (
        <nav className="fixed inset-x-0 top-16 z-30 border-b border-slate-800 bg-[#0b101d] p-3 lg:hidden">
          {navigation.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              {...(item.end === undefined ? {} : { end: item.end })}
              onClick={() => setMenuOpen(false)}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded-lg px-3 py-3 text-sm text-slate-400",
                  isActive && "bg-violet-500/10 text-violet-300",
                )
              }
            >
              <item.icon className="size-4" />
              {item.label}
            </NavLink>
          ))}
        </nav>
      )}

      <main className="lg:pl-64">
        <div className="mx-auto min-h-screen max-w-7xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
          <Outlet />
        </div>
      </main>
    </div>
  );
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={cn("flex h-20 items-center gap-3 border-b border-slate-800 px-5", compact && "h-auto border-0 p-0")}>
      <span className="grid size-9 place-items-center rounded-lg bg-violet-500 text-white">
        <Sparkles className="size-4" />
      </span>
      <div>
        <p className="text-sm font-bold tracking-tight">InterviewMate</p>
        {!compact && <p className="text-[10px] uppercase tracking-[0.18em] text-slate-600">Agent workspace</p>}
      </div>
    </div>
  );
}
