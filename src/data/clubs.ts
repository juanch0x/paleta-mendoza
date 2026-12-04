// Club data. It is also seeded into the D1 `clubs` table (`pnpm db:seed:*`);
// public pages keep reading this module until a later phase moves them to D1.
export const clubs = {
  "gimnasia-y-esgrima": {
    name: "Gimnasia y Esgrima",
    logo: "/images/clubs/gimnasia-y-esgrima.png",
  },
  regatas: {
    name: "Regatas",
    logo: "/images/clubs/regatas.png",
  },
  "club-social-maipu": {
    name: "Club Social Maipú",
    logo: "/images/clubs/club-social-maipu.png",
  },
  "villa-emilia": {
    name: "Villa Emilia",
    logo: "/images/clubs/villa-emilia.png",
  },
} as const;

export type ClubId = keyof typeof clubs;

/** Classes for a club's round logo mark, used when a club has no override. */
export const DEFAULT_CLUB_MARK_CLASS_NAME = "border-accent/70 bg-white p-1.5";

// Presentation, not data: it stays in code, keyed by club slug, so a club
// added in D1 still renders with the default mark.
const clubMarkClassNames: Readonly<Record<string, string>> = {
  "gimnasia-y-esgrima": "border-accent/70 bg-white p-0.5",
};

/** Classes for the logo mark of the club with this slug. */
export function clubMarkClassName(clubId: string): string {
  return clubMarkClassNames[clubId] ?? DEFAULT_CLUB_MARK_CLASS_NAME;
}
