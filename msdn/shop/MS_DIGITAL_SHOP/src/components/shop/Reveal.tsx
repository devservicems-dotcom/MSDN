import type { ReactElement, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

// Fades a block in the first time it enters the viewport. Content stays visible without
// IntersectionObserver or when the visitor prefers reduced motion.
export function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}): ReactElement {
  const node = useRef<HTMLDivElement | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const element = node.current;
    const canObserve =
      element !== null &&
      typeof IntersectionObserver !== "undefined" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!canObserve) {
      setShown(true);
    }
    const observer = canObserve
      ? new IntersectionObserver(
          (entries, self) => {
            if (entries.some((entry) => entry.isIntersecting)) {
              setShown(true);
              self.disconnect();
            }
          },
          { rootMargin: "0px 0px -8% 0px", threshold: 0.06 },
        )
      : null;
    if (observer !== null && element !== null) {
      observer.observe(element);
    }
    return () => {
      observer?.disconnect();
    };
  }, []);
  return (
    <div
      ref={node}
      className={`reveal-block ${shown ? "is-shown" : ""} ${className}`}
      style={{ transitionDelay: `${delay}ms` }}
    >
      {children}
    </div>
  );
}
