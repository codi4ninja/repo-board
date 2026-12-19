export const PROVIDERS = [
  { id: "github", name: "GitHub" },
  { id: "bitbucket", name: "Bitbucket Cloud" },
] as const;

export type Provider = (typeof PROVIDERS)[number]["id"];
