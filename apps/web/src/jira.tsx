import jiraIcon from "./assets/jira.png";
import { tf } from "./i18n";

export type JiraSettings = { baseUrl: string; patterns: string[] };

export type JiraTicket = { key: string; url: string };

const regexCache = new Map<string, RegExp>();

function ticketRegex(patterns: string[]): RegExp | null {
  if (patterns.length === 0) return null;
  const source = `(?<![A-Za-z0-9])(?:${patterns.join("|")})-\\d+(?![A-Za-z0-9])`;
  let regex = regexCache.get(source);
  if (!regex) {
    regex = new RegExp(source, "gi");
    regexCache.set(source, regex);
  }
  return regex;
}

// Los patrones llegan validados por la API (solo letras, dígitos y guion bajo), así que son seguros dentro de una RegExp.
export function findJiraTickets(jira: JiraSettings | undefined, ...texts: Array<string | null | undefined>): JiraTicket[] {
  if (!jira?.baseUrl || jira.patterns.length === 0) return [];
  const regex = ticketRegex(jira.patterns);
  if (!regex) return [];
  const keys = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    for (const match of text.matchAll(regex)) keys.add(match[0].toUpperCase());
  }
  return [...keys].map((key) => ({ key, url: `${jira.baseUrl}/browse/${key}` }));
}

export function JiraLinks({ tickets }: { tickets: JiraTicket[] }) {
  return (
    <>
      {tickets.map((ticket) => (
        <a key={ticket.key} className="jira-icon" href={ticket.url} target="_blank" rel="noreferrer" aria-label={tf("Abrir {ticket} en Jira", { ticket: ticket.key })}>
          <img src={jiraIcon} alt="" width={14} height={14} />
        </a>
      ))}
    </>
  );
}
