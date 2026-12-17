import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils";

const THRESHOLD = 240;

/** Full-width text block: long content starts clamped and can be expanded or collapsed; nothing is cut off for good. */
export function ExpandableText({ text, className, threshold = THRESHOLD }: { text: string; className?: string; threshold?: number }) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const long = text.length > threshold || text.split("\n").length > 4;
  return <div className="min-w-0 space-y-2">
    <p id={id} className={cn("whitespace-pre-wrap break-words text-sm leading-6 text-gray-800 [overflow-wrap:anywhere] dark:text-white/90", long && !expanded && "line-clamp-3", className)}>{text}</p>
    {long && <Button type="button" variant="link" size="xs" aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(value => !value)}>
      {expanded ? "Ver menos" : "Ver observación completa"}
    </Button>}
  </div>;
}
