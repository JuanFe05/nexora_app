import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import flatpickr from "flatpickr";
import { Spanish } from "flatpickr/dist/l10n/es.js";
import "flatpickr/dist/flatpickr.css";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { CalendarIcon } from "@/icons";
import { CalendarPanel, toIso } from "./calendar-panel";

type DateFieldProps = {
  id: string;
  label: string;
  /** ISO date (YYYY-MM-DD) or empty; the visible text is formatted as dd/mm/aaaa. */
  value: string;
  onChange: (value: string) => void;
  error?: string;
  required?: boolean;
  disabled?: boolean;
  /** Latest selectable date: "today" or an ISO date; later days are disabled in the calendar. */
  maxDate?: string;
  "aria-describedby"?: string;
};

const ISO_FORMAT = "Y-m-d";

/** TailAdmin "Date Picker Input": flatpickr over a text input with the calendar icon at its end. */
export function DateField({
  id,
  label,
  value,
  onChange,
  error,
  required,
  disabled,
  maxDate,
  "aria-describedby": describedBy,
}: DateFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState({ shift: 0, up: false });
  const now = new Date();
  const today = toIso(now.getFullYear(), now.getMonth(), now.getDate());
  const max = maxDate === "today" ? today : maxDate;
  const pickerRef = useRef<flatpickr.Instance | null>(null);
  const emit = useEffectEvent((next: string) => onChange(next));
  const description =
    [describedBy, error ? `${id}-error` : undefined]
      .filter(Boolean)
      .join(" ") || undefined;

  useEffect(() => {
    if (!inputRef.current) return;
    const picker = flatpickr(inputRef.current, {
      mode: "single",
      clickOpens: false,
      dateFormat: "d/m/Y",
      locale: Spanish,
      maxDate:
        maxDate && maxDate !== "today"
          ? new Date(`${maxDate}T00:00:00`)
          : maxDate,
      onChange: ([date], _text, instance) =>
        emit(date ? instance.formatDate(date, ISO_FORMAT) : ""),
    });
    pickerRef.current = picker;
    return () => {
      picker.destroy();
      pickerRef.current = null;
    };
  }, [maxDate]);

  useEffect(() => {
    const picker = pickerRef.current;
    if (!picker) return;
    if (value) picker.setDate(value, false, ISO_FORMAT);
    else picker.clear(false);
  }, [value, maxDate]);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  // Keep the floating panel inside the viewport (shift sideways, flip upwards when below is cramped).
  useLayoutEffect(() => {
    if (!open || !popoverRef.current || !rootRef.current) return;
    const panel = popoverRef.current.getBoundingClientRect();
    const field = rootRef.current.getBoundingClientRect();
    const margin = 8;
    const shift = Math.min(
      0,
      window.innerWidth - margin - panel.right,
    ) || Math.max(0, margin - panel.left);
    const below = window.innerHeight - field.bottom;
    setPlacement({
      shift,
      up: below < panel.height + margin && field.top > below,
    });
  }, [open]);

  const select = (iso: string) => {
    onChange(iso);
    setOpen(false);
    inputRef.current?.focus();
  };

  return (
    <Field controlId={id} className="min-w-0">
      <FieldLabel>
        {label}
        {required && (
          <span aria-hidden="true" className="text-red-500">
            *
          </span>
        )}
      </FieldLabel>
      <div ref={rootRef} className="relative">
        <Input
          ref={inputRef}
          type="text"
          placeholder="dd/mm/aaaa"
          className="pe-10"
          required={required}
          disabled={disabled}
          aria-invalid={Boolean(error)}
          aria-describedby={description}
          onClick={() => !disabled && setOpen((o) => !o)}
          onKeyDown={(event) => {
            if (disabled) return;
            if (
              event.key === "Enter" ||
              event.key === " " ||
              event.key === "ArrowDown"
            ) {
              event.preventDefault();
              setOpen(true);
            } else if (event.key === "Escape") setOpen(false);
          }}
        />
        <span className="pointer-events-none absolute inset-e-3.5 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400">
          <CalendarIcon className="size-5" />
        </span>
        {open && !disabled && (
          <div
            ref={popoverRef}
            style={{
              width: "min(21rem, calc(100vw - 1rem))",
              translate: `${placement.shift}px 0`,
            }}
            className={`absolute inset-s-0 z-50 animate-in fade-in zoom-in-95 duration-150 ${
              placement.up ? "bottom-full mb-2" : "top-full mt-2"
            }`}
          >
            <CalendarPanel
              value={value}
              max={max}
              today={today}
              onSelect={select}
              onClose={() => {
                setOpen(false);
                inputRef.current?.focus();
              }}
            />
          </div>
        )}
      </div>
      {error && (
        <p
          id={`${id}-error`}
          className="text-sm text-red-500 dark:text-red-400"
        >
          {error}
        </p>
      )}
    </Field>
  );
}
