// Club logos the admin may choose from. Each one is a file under
// `public/images/clubs/`, deployed with the site. The admin cannot upload
// logos: a new logo is added by committing the file and listing it here
// (`club-logos.test.ts` fails if this list and the folder drift apart).

/** A selectable logo: its public path and the label shown in the admin. */
export type ClubLogo = { path: string; label: string };

export const CLUB_LOGOS: readonly ClubLogo[] = [
  { path: "/images/clubs/club-social-maipu.png", label: "Club Social Maipú" },
  {
    path: "/images/clubs/gimnasia-y-esgrima.png",
    label: "Gimnasia y Esgrima",
  },
  { path: "/images/clubs/regatas.png", label: "Regatas" },
  { path: "/images/clubs/villa-emilia.png", label: "Villa Emilia" },
];

/** The paths of {@link CLUB_LOGOS}, which validation accepts. */
export const CLUB_LOGO_PATHS: readonly string[] = CLUB_LOGOS.map(
  logo => logo.path
);
