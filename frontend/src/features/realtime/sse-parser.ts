export type SseFrame = { id?: string; type: string; data: string };

/** Incremental line parser; a trailing CR can belong to a split CRLF. */
export function createSseParser(receive: (frame: SseFrame) => void) {
  let buffer = "";
  let id: string | undefined;
  let type = "message";
  let data: string[] = [];
  return (chunk: string) => {
    buffer += chunk;
    for (;;) {
      const index = buffer.search(/[\r\n]/);
      if (index < 0 || (buffer[index] === "\r" && index === buffer.length - 1)) return;
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + (buffer[index] === "\r" && buffer[index + 1] === "\n" ? 2 : 1));
      if (!line) {
        if (data.length || type === "ready") receive({ id, type, data: data.join("\n") });
        id = undefined; type = "message"; data = [];
      } else if (!line.startsWith(":")) {
        const colon = line.indexOf(":");
        const field = colon < 0 ? line : line.slice(0, colon);
        const value = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
        if (field === "id" && !value.includes("\0")) id = value;
        if (field === "event") type = value;
        if (field === "data") data.push(value);
      }
    }
  };
}
