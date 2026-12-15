export function repoSearchTerms(value: string): string[] {
  return value.split(",").map((term) => term.trim().toLowerCase()).filter(Boolean);
}

export function matchesRepoSearch(value: string, terms: string[]): boolean {
  return terms.some((term) => value.toLowerCase().includes(term));
}
