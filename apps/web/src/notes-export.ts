import { strToU8, zipSync } from "fflate";
import type { Note } from "./notes-model";

function escapeMarkdown(value: string): string {
  return value.replace(/[\\`*_[\]{}<>#+.!|~-]/g, "\\$&");
}

export function noteFilename(note: Note): string {
  const title = Array.from(note.title.replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, " ").trim())
    .slice(0, 48).join("").replace(/[. ]+$/g, "");
  const safeTitle = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(title) ? `_${title}` : title;
  return `${safeTitle || "nota"}-${note.id}.md`;
}

export function noteMarkdown(note: Note): string {
  const title = escapeMarkdown(note.title.replace(/\r\n?|\n/g, " "));
  const description = note.description
    ? `\n\n${note.description.replace(/\r\n?/g, "\n").split("\n").map((line) => `> ${escapeMarkdown(line)}`).join("\n")}`
    : "";
  const content = note.markdown ? `\n\n${note.markdown}` : "";
  return `---\nstatus: ${JSON.stringify(note.status)}\ncreated: ${JSON.stringify(note.createdAt)}\nupdated: ${JSON.stringify(note.updatedAt)}\n---\n\n# ${title}${description}${content}\n`;
}

export function notesExport(notes: Note[]): { filename: string; data: Uint8Array; type: string } {
  if (notes.length === 0) throw new Error("No notes selected");
  if (notes.length === 1) {
    return { filename: noteFilename(notes[0]), data: strToU8(noteMarkdown(notes[0])), type: "text/markdown;charset=utf-8" };
  }
  const files: Record<string, Uint8Array> = {};
  for (const note of notes) files[noteFilename(note)] = strToU8(noteMarkdown(note));
  return { filename: "notes.zip", data: zipSync(files), type: "application/zip" };
}
