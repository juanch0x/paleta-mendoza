import { activeTournamentConfig } from "@/data/active-tournament-config";
import type { ClubId } from "@/data/clubs";
import TournamentIdentity from "./TournamentIdentity";

export type TournamentViewIdentity = {
  eyebrow: string;
  name: string;
  hostClubName: string;
  clubId: ClubId;
  generalHref: string;
  agendaHref: string;
  /** Optional note shown under the view tabs. */
  disclaimer?: string;
};

type Props = {
  activeView: "general" | "agenda";
  /** Defaults to the federation tournament. */
  identity?: TournamentViewIdentity;
};

const federationIdentity: TournamentViewIdentity = {
  eyebrow: "Torneo activo",
  name: activeTournamentConfig.edition,
  hostClubName: activeTournamentConfig.hostClubName,
  clubId: activeTournamentConfig.clubId,
  generalHref: "/torneo/",
  agendaHref: "/torneo/agenda/",
  disclaimer:
    "Información orientativa. Para horarios, cambios y resultados oficiales, consultá los canales de la Federación de Paleta de Mendoza.",
};

export default function TournamentViewHeader({
  activeView,
  identity = federationIdentity,
}: Props) {
  return (
    <header className="mt-8">
      <TournamentIdentity
        eyebrow={identity.eyebrow}
        edition={identity.name}
        hostClubName={identity.hostClubName}
        clubId={identity.clubId}
      />
      <nav
        className="border-border relative mt-5 flex items-center gap-5 border-b pb-3 text-sm"
        aria-label="Vista del torneo"
      >
        {activeView === "general" ? (
          <span className="border-accent text-accent -mb-3 border-b-2 pb-3 font-semibold">
            Vista general
          </span>
        ) : (
          <a
            href={identity.generalHref}
            className="text-foreground/65 hover:text-foreground transition"
          >
            Vista general
          </a>
        )}
        {activeView === "agenda" ? (
          <span className="border-accent text-accent -mb-3 border-b-2 pb-3 font-semibold">
            Agenda por día
          </span>
        ) : (
          <a
            href={identity.agendaHref}
            className="text-foreground/65 hover:text-foreground transition"
          >
            Agenda por día
          </a>
        )}
      </nav>
      {identity.disclaimer && (
        <p className="text-foreground/60 mt-4 text-xs leading-5">
          {identity.disclaimer}
        </p>
      )}
    </header>
  );
}
