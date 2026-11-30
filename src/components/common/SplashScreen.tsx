import { useEffect, useState } from "react";
import postliteLogo from "@/assets/postlite_logo.png";
import qubaLabsLogo from "@/assets/qubalabs_logo.png";

export type SplashStyle = "cyber" | "fluent" | "minimal" | "off";

const STORAGE_KEY = "postlite_splash_style";

export function getSavedSplashStyle(): SplashStyle {
  const val = localStorage.getItem(STORAGE_KEY);
  if (val === "cyber" || val === "fluent" || val === "minimal" || val === "off") {
    return val;
  }
  return "cyber";
}

export function saveSplashStyle(style: SplashStyle): void {
  localStorage.setItem(STORAGE_KEY, style);
}

export function SplashScreen({
  style,
  onDone,
}: {
  style: SplashStyle;
  onDone: () => void;
}) {
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (style === "off") {
      onDone();
      return;
    }
    const duration = style === "minimal" ? 550 : 1150;
    const fadeTimer = setTimeout(() => setFading(true), duration);
    const doneTimer = setTimeout(onDone, duration + 250);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(doneTimer);
    };
  }, [style, onDone]);

  if (style === "off") return null;

  return (
    <div
      onClick={onDone}
      title="Click to skip"
      className={`fixed inset-0 z-[100] flex cursor-pointer flex-col items-center justify-center transition-opacity duration-250 ${
        fading ? "opacity-0" : "opacity-100"
      } ${
        style === "cyber"
          ? "bg-[#081124] text-white"
          : style === "fluent"
          ? "bg-[var(--bg-base)]/90 backdrop-blur-xl text-[var(--text-primary)]"
          : "bg-[#0b1220] text-white"
      }`}
    >
      {style === "cyber" && (
        <div className="flex flex-col items-center">
          <div className="relative mb-5">
            <div className="absolute -inset-4 rounded-full bg-cyan-500/20 blur-2xl" />
            <img
              src={postliteLogo}
              alt="PostLite Logo"
              className="relative h-24 w-24 rounded-2xl border border-cyan-400/30 shadow-2xl"
            />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Post<span className="text-cyan-400">Lite</span>
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Super-Lite Offline-First API Client &amp; Evidence Studio
          </p>
          <div className="mt-6 h-1 w-48 overflow-hidden rounded-full bg-slate-800">
            <div className="h-full w-full origin-left animate-pulse rounded-full bg-gradient-to-r from-blue-500 to-cyan-400" />
          </div>
        </div>
      )}

      {style === "fluent" && (
        <div className="flex w-80 flex-col items-center rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 p-7 shadow-2xl">
          <img
            src={postliteLogo}
            alt="PostLite Logo"
            className="mb-4 h-20 w-20 rounded-xl shadow-lg"
          />
          <h1 className="text-xl font-semibold tracking-tight">PostLite</h1>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Postman-Compatible • Evidence Studio
          </p>
          <div className="mt-5 h-1 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <div className="h-full w-2/3 animate-pulse rounded-full bg-[var(--accent)]" />
          </div>
        </div>
      )}

      {style === "minimal" && (
        <div className="flex items-center gap-3">
          <img
            src={postliteLogo}
            alt="PostLite Logo"
            className="h-12 w-12 rounded-xl border border-cyan-500/30"
          />
          <div>
            <div className="text-lg font-bold">PostLite</div>
            <div className="text-[11px] text-cyan-400">Loading workspace...</div>
          </div>
        </div>
      )}

      {/* Published by QubaLabs Footer */}
      <div className="absolute bottom-7 flex items-center gap-2.5 rounded-full border border-white/10 bg-black/25 px-4 py-1.5 backdrop-blur-sm">
        <img
          src={qubaLabsLogo}
          alt="QubaLabs"
          className="h-6 w-6 rounded-md object-cover"
        />
        <span className="text-xs text-slate-300">
          Published by <strong className="font-semibold text-white">Quba</strong>
          <strong className="font-semibold text-cyan-400">Labs</strong>
        </span>
      </div>
    </div>
  );
}
