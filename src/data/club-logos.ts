// Club logos the admin may choose from. Each one is a file under
// `public/images/clubs/`, deployed with the site. The admin cannot upload
// logos: a new logo is added by committing the file and listing it here
// (`club-logos.test.ts` fails if this list and the folder drift apart).
export const CLUB_LOGO_PATHS: readonly string[] = [
  "/images/clubs/club-social-maipu.png",
  "/images/clubs/gimnasia-y-esgrima.png",
  "/images/clubs/regatas.png",
  "/images/clubs/villa-emilia.png",
];
