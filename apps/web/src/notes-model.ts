export const statuses = ["todo", "progress", "done", "discard"] as const;
export type Status = (typeof statuses)[number];
export type NoteSortField = "date" | "status" | "title";
export type NoteSortDirection = "asc" | "desc";
export type Note = {
  id: number; spaceId: number; title: string; description: string; markdown: string; status: Status;
  createdAt: string; updatedAt: string; statusChangedAt: string; hidden: boolean; autoHideSuppressed: boolean; revision: number;
};
const WEEK = 7 * 24 * 60 * 60 * 1000;

export function isFinishedStatus(status: Status): boolean {
  return status === "done" || status === "discard";
}

export function isHidden(note: Note, now: number): boolean {
  return isFinishedStatus(note.status)
    && (note.hidden || (!note.autoHideSuppressed && now - Date.parse(note.statusChangedAt) >= WEEK));
}

function searchable(value: string): string {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase();
}

export function visibleNotes(notes: Note[], search: string, showHidden: boolean, now: number): Note[] {
  const term = searchable(search.trim());
  return notes.filter((note) => term
    ? searchable(`${note.title}\n${note.description}\n${note.markdown}`).includes(term)
    : showHidden || !isHidden(note, now));
}

export function sortNotes(notes: Note[], field: NoteSortField, direction: NoteSortDirection, locale: string): Note[] {
  const titles = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  const multiplier = direction === "asc" ? 1 : -1;
  return [...notes].sort((a, b) => {
    const comparison = field === "date" ? Date.parse(a.createdAt) - Date.parse(b.createdAt)
      : field === "status" ? statuses.indexOf(a.status) - statuses.indexOf(b.status)
        : titles.compare(a.title, b.title);
    return comparison * multiplier || a.id - b.id;
  });
}
