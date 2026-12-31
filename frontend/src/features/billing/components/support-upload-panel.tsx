import { FileUp } from "lucide-react";
import { FileImport, type FileImportProps } from "@/components/shared/file-import/file-import";
import { formatSize } from "../support-types";
import { Panel } from "./record-information";

/** «Carga de soportes»: the upload area shared by the first delivery and the return corrections. */
export function SupportUploadPanel({ limit, ...props }: { limit: number } & Omit<FileImportProps, "title" | "description" | "hideHeader">) {
  return (
    <Panel id="support-upload-title" title="Carga de soportes" description={`Formato aceptado: PDF, máximo ${formatSize(limit)} por archivo.`}
      icon={<FileUp className="size-4" />} className="shrink-0">
      <FileImport {...props} hideHeader className="p-4 sm:p-6" />
    </Panel>
  );
}
