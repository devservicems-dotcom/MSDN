import { cn } from "@/lib/utils";

/** Logo MS AGENT STUDIO : reprend le « M » et le point de MS DIGITAL NETWORK, dans une tuile d'agent reliée à un nœud. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={cn("size-9 shrink-0", className)}
      role="img"
      aria-label="MS AGENT STUDIO"
    >
      <defs>
        <linearGradient id="msas-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1e3cff" />
          <stop offset=".6" stopColor="#1f7bff" />
          <stop offset="1" stopColor="#27e1ff" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="18" fill="url(#msas-g)" />
      <rect
        x="3"
        y="3"
        width="58"
        height="58"
        rx="17"
        fill="none"
        stroke="#8fe9ff"
        strokeOpacity=".55"
        strokeWidth="2"
      />
      <path
        d="M15 46V19.5a2.5 2.5 0 0 1 4.3-1.7L32 31l12.7-13.2A2.5 2.5 0 0 1 49 19.5V36"
        fill="none"
        stroke="#fff"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="49" cy="46.5" r="4.2" fill="#fff" />
      <circle cx="32" cy="46.5" r="2.6" fill="#fff" fillOpacity=".85" />
      <path d="M36 46.5h8" stroke="#fff" strokeOpacity=".7" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      {!compact && (
        <span className="leading-none">
          <span className="font-display block text-[15px] font-bold tracking-tight">
            MS AGENT <span className="text-brand">STUDIO</span>
          </span>
          <span className="mt-1 block text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            MS Digital Network
          </span>
        </span>
      )}
    </span>
  );
}
