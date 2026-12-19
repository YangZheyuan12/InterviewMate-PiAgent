import { AlertCircle, LoaderCircle } from "lucide-react";

export function LoadingState({ label = "正在加载…" }: { label?: string }) {
  return (
    <div className="flex min-h-56 items-center justify-center gap-3 rounded-xl border border-slate-800 bg-slate-950/50 text-sm text-slate-400">
      <LoaderCircle className="size-4 animate-spin text-violet-400" />
      {label}
    </div>
  );
}
export function ErrorState({ message }: { message: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 text-sm text-rose-200">
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      {message}
    </div>
  );
}
