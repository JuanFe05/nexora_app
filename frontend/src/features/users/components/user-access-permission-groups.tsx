import { useState, type ReactNode } from "react";
import { Accordion, AccordionItem, AccordionHeader, AccordionTrigger, AccordionPanel } from "@/components/ui/accordion";
import { Table, TableHeader, TableBody, TableRow, TableCell, TableContainer } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import type { PermissionRow } from "./user-access-permission-model";
export function PermissionState({ row }: { row: PermissionRow }) {
 return <Badge variant={row.estado === "permitido" ? "success" : "error"}>{row.estado === "permitido" ? "Permitido" : "Denegado"}</Badge>;
}
export function PermissionTable({ rows, action, configured = false }: { rows: PermissionRow[]; action?: (row: PermissionRow) => ReactNode; configured?: boolean }) {
 return <TableContainer><Table><TableHeader><TableRow>{["Permiso", "Código", "Módulo", configured ? "Tipo" : "Origen", "Estado", ...(action ? ["Acción"] : [])].map(title => <TableCell isHeader key={title}>{title}</TableCell>)}</TableRow></TableHeader><TableBody>{rows.map(row => <TableRow key={row.codigo}><TableCell>{row.nombre}</TableCell><TableCell className="break-all">{row.codigo}</TableCell><TableCell>{row.modulo}</TableCell><TableCell>{configured ? <Badge variant={row.exception === "otorgado" ? "success" : "error"}>{row.exception === "otorgado" ? "Otorgado" : "Revocado"}</Badge> : row.origen}</TableCell><TableCell><PermissionState row={row} /></TableCell>{action && <TableCell>{action(row)}</TableCell>}</TableRow>)}</TableBody></Table></TableContainer>;
}
export function PermissionGroups({ rows, action, searchModule = false }: { rows: PermissionRow[]; action?: (row: PermissionRow) => ReactNode; searchModule?: boolean }) {
 const [search, setSearch] = useState(""); const [module, setModule] = useState("all"); const [state, setState] = useState("all");
 const modules = [...new Set(rows.map(r => r.modulo))];
 const filtered = rows.filter(r => (module === "all" || r.modulo === module) && (state === "all" || r.estado === state) && `${r.nombre} ${r.codigo} ${searchModule ? r.modulo : ""}`.toLowerCase().includes(search.toLowerCase()));
 return <div className="min-w-0 space-y-4"><div className="grid min-w-0 gap-3 sm:grid-cols-3"><Input type="search" aria-label="Buscar permisos" placeholder={searchModule ? "Buscar por nombre, código o módulo" : "Buscar por nombre o código"} value={search} onChange={e => setSearch(e.target.value)} /><Select value={module} onValueChange={v => setModule(v ?? "all")}><SelectTrigger aria-label="Módulo"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos los módulos</SelectItem>{modules.map(m => <SelectItem key={m} value={m}>{m}</SelectItem>)}</SelectContent></Select><Select value={state} onValueChange={v => setState(v ?? "all")}><SelectTrigger aria-label="Estado efectivo"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">Todos</SelectItem><SelectItem value="permitido">Permitido</SelectItem><SelectItem value="denegado">Denegado</SelectItem></SelectContent></Select></div>{!filtered.length && <p>No hay permisos que coincidan con los filtros.</p>}<Accordion defaultValue={modules} multiple>{modules.filter(m => filtered.some(r => r.modulo === m)).map(m => <AccordionItem key={m} value={m}><AccordionHeader><AccordionTrigger><span className="min-w-0 break-words">{m} ({filtered.filter(r => r.modulo === m).length} / {rows.filter(r => r.modulo === m).length})</span></AccordionTrigger></AccordionHeader><AccordionPanel keepMounted><PermissionTable rows={filtered.filter(r => r.modulo === m)} action={action} /></AccordionPanel></AccordionItem>)}</Accordion></div>;
}
