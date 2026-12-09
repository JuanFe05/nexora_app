import { useState, type FormEvent } from "react";
import { Hash, ShieldCheck, Tag, TextAlignStart, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { createOwnCatalogItem, updateOwnCatalogItem, type OwnCatalogInput } from "../api/billing-api";
import { errorMessage } from "../sync-format";

export type OwnCatalogRecord = { id: string; codigo?: string | null; nombre?: string | null; descripcion?: string | null; activo?: boolean | null };

const formId = "own-catalog-form";
/** Column sizes of each own catalog (code, name); they mirror the API limits. */
const limits: Record<string, { code: number; name: number }> = {
  "estados-gestion": { code: 20, name: 50 },
  "estados-devoluciones": { code: 30, name: 100 },
};
const defaultLimits = { code: 30, name: 200 };
const statusItems = [{ value: "activo", label: "Activo" }, { value: "inactivo", label: "Inactivo" }];
const iconClass = "pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-gray-400 dark:text-gray-500";
const errorClass = "text-sm text-red-500 dark:text-red-400";

/** Create (no `record`) or edit a record of a NEXORA-owned catalog; `noun` is e.g. "motivo de devolución". */
export function OwnCatalogDialog({ slug, noun, record, onClose, onSaved }: {
  slug: string; noun: string; record?: OwnCatalogRecord; onClose: () => void; onSaved: () => void;
}) {
  const { code: codeMax, name: nameMax } = limits[slug] ?? defaultLimits;
  const [code, setCode] = useState(record?.codigo ?? "");
  const [name, setName] = useState(record?.nombre ?? "");
  const [description, setDescription] = useState(record?.descripcion ?? "");
  const [status, setStatus] = useState(record?.activo === false ? "inactivo" : "activo");
  const [validate, setValidate] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const codeError = !code.trim() ? "El código es obligatorio." : undefined;
  const nameError = !name.trim() ? "El nombre es obligatorio." : undefined;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidate(true);
    if (codeError || nameError || pending) return;
    const body: OwnCatalogInput = { codigo: code.trim(), nombre: name.trim(), descripcion: description.trim() || null, activo: status === "activo" };
    setPending(true);
    setError(undefined);
    try {
      if (record) await updateOwnCatalogItem(slug, record.id, body);
      else await createOwnCatalogItem(slug, body);
      onSaved();
      onClose();
    } catch (cause: unknown) {
      setError(errorMessage(cause, "No se pudo guardar el registro."));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
      <DialogContent aria-busy={pending} className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-xl">
        <DialogHeader>
          <div className="flex items-center gap-3 pe-8">
            <div className="rounded-xl bg-brand-50 p-3 text-brand-500 dark:bg-brand-500/10"><Undo2 aria-hidden="true" className="size-5" /></div>
            <div className="space-y-1">
              <DialogTitle>{record ? "Editar" : "Nuevo"} {noun}</DialogTitle>
              <DialogDescription>Los cambios se aplican de inmediato al catálogo.</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="-mx-2 overflow-y-auto px-2 py-1">
          <form id={formId} noValidate onSubmit={submit} className="space-y-5 py-2">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field controlId="own-catalog-code" data-invalid={validate && Boolean(codeError)}>
                <FieldLabel>Código</FieldLabel>
                <div className="relative">
                  <Hash aria-hidden="true" className={iconClass} />
                  <Input value={code} maxLength={codeMax} autoFocus disabled={pending} className="ps-10" placeholder="Ej. EN_REVISION"
                    aria-invalid={validate && Boolean(codeError)} onChange={event => setCode(event.target.value)} />
                </div>
                {validate && codeError && <p role="alert" className={errorClass}>{codeError}</p>}
              </Field>
              <Field controlId="own-catalog-status">
                <FieldLabel>Estado</FieldLabel>
                <Select value={status} items={statusItems} disabled={pending} onValueChange={value => { if (value) setStatus(value); }}>
                  <SelectTrigger id="own-catalog-status" aria-label="Estado" className="h-11">
                    <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-gray-400 dark:text-gray-500" />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {statusItems.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field controlId="own-catalog-name" data-invalid={validate && Boolean(nameError)}>
              <FieldLabel>Nombre</FieldLabel>
              <div className="relative">
                <Tag aria-hidden="true" className={iconClass} />
                <Input value={name} maxLength={nameMax} disabled={pending} className="ps-10" placeholder="Nombre del registro"
                  aria-invalid={validate && Boolean(nameError)} onChange={event => setName(event.target.value)} />
              </div>
              {validate && nameError && <p role="alert" className={errorClass}>{nameError}</p>}
            </Field>
            <Field controlId="own-catalog-description">
              <FieldLabel><TextAlignStart aria-hidden="true" className="size-4 text-gray-400" />Descripción <span className="font-normal text-gray-400">(opcional)</span></FieldLabel>
              <Textarea value={description} maxLength={500} rows={4} disabled={pending} placeholder="Detalle breve del uso de este registro"
                onChange={event => setDescription(event.target.value)} />
              <p className="text-right text-xs tabular-nums text-gray-500 dark:text-gray-400">{description.length} / 500</p>
            </Field>
            {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-500/15 dark:text-red-300">{error}</p>}
          </form>
        </div>
        <DialogFooter className="border-t border-gray-200 bg-gray-50/50 dark:border-gray-800 dark:bg-gray-900/30">
          <Button type="button" variant="outline" size="lg" disabled={pending} onClick={onClose}>Cancelar</Button>
          <Button type="submit" form={formId} size="lg" disabled={pending}>
            {pending && <Spinner aria-label="Guardando" />}{pending ? "Guardando…" : "Guardar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
