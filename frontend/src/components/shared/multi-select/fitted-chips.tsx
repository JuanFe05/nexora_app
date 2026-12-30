import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { MultiSelectValue } from "./index";

const GAP = 8;
/** Room kept for the «+N» counter. */
const COUNTER_WIDTH = 48;

/**
 * One row of chips that never changes the field's size: shows the leading selections that fit and
 * groups the rest in «+N», whose tooltip lists them.
 */
export function FittedChips({ values, nameOf, chip }: {
  values: MultiSelectValue[];
  nameOf: (value: MultiSelectValue) => string;
  chip: (value: MultiSelectValue) => ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(Number.MAX_SAFE_INTEGER);
  const labels = values.map(nameOf).join("\n");

  useLayoutEffect(() => {
    const box = row.current;
    const sizes = ruler.current;
    if (!box || !sizes) return;
    function measure() {
      const available = box!.clientWidth;
      // Not laid out yet: render everything, the row clips it until it can be measured.
      if (!available) { setCount(Number.MAX_SAFE_INTEGER); return; }
      const widths = Array.from(sizes!.children, child => (child as HTMLElement).offsetWidth);
      let used = 0;
      let fitting = 0;
      for (const [index, width] of widths.entries()) {
        const next = used + width + (index ? GAP : 0);
        const reserved = index < widths.length - 1 ? GAP + COUNTER_WIDTH : 0;
        if (next + reserved > available) break;
        used = next;
        fitting += 1;
      }
      setCount(Math.max(1, fitting));
    }
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(sizes);
    return () => observer.disconnect();
  }, [labels]);

  const hidden = values.slice(count).map(nameOf);
  return <div ref={row} className="relative flex w-full min-w-0 flex-nowrap items-center gap-2 overflow-hidden">
    {values.slice(0, count).map(chip)}
    {hidden.length > 0 && <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={<span />} tabIndex={0} aria-label={`${hidden.length} más: ${hidden.join(", ")}`}
          className="shrink-0 rounded-full border border-gray-200 bg-gray-100 px-2 py-1 text-xs font-medium text-gray-600 dark:border-gray-800 dark:bg-white/5 dark:text-gray-300">
          +{hidden.length}
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">
          <ul className="space-y-1">{hidden.map(name => <li key={name}>{name}</li>)}</ul>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>}
    {/* Off-flow ruler with one box per selection; the label is drawn by CSS so it adds no duplicate text. */}
    <div ref={ruler} aria-hidden="true" className="invisible absolute top-0 left-0 flex w-max flex-nowrap">
      {values.map(value => <span key={String(value)} data-label={nameOf(value)}
        className="inline-flex shrink-0 items-center gap-1.5 border py-1 ps-2.5 pe-1.5 text-sm font-normal whitespace-nowrap before:content-[attr(data-label)]">
        <span className="size-3.5" />
      </span>)}
    </div>
  </div>;
}
