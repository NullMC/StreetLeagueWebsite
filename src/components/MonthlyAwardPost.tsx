import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faInstagram } from "@fortawesome/free-brands-svg-icons";
import type { MonthlyAward } from "../lib/playerOfMonth";
import type { Team } from "../types";
import { PersonName } from "./PersonName";

type Kind = "player" | "staff";

const copy: Record<Kind, { badge: string; title: string; profile: string; empty: string; emptyText: string }> = {
  player: {
    badge: "POTM",
    title: "Player of the Month",
    profile: "Profilo giocatore",
    empty: "Player of the Month non ancora assegnato",
    emptyText: "Il riconoscimento verrà mostrato qui quando sarà pubblicato.",
  },
  staff: {
    badge: "Staff",
    title: "Staff of the Month",
    profile: "Profilo staff",
    empty: "Staff del mese non ancora assegnato",
    emptyText: "Il riconoscimento verrà mostrato qui quando sarà pubblicato.",
  },
};

/** Only web links ever become a link on the public page. */
const webLink = (value?: string | null) => {
  const url = value?.trim();
  return url && /^https?:\/\//i.test(url) ? url : null;
};

/**
 * POTM / Staff of the month as the original Instagram post: the graphic is shown whole, at the
 * proportions of the uploaded file, with nothing printed over it (the post already carries the
 * name, team and month). Name and team appear as text only when no graphic was uploaded.
 */
export function MonthlyAwardPost({ kind, item, teams = [] }: { kind: Kind; item: MonthlyAward | null; teams?: Team[] }) {
  const text = copy[kind];
  if (!item?.player) {
    return (
      <article className="award-post award-post--empty" data-kind={kind}>
        <header className="award-post__head">
          <span className="award-post__badge">{text.badge}</span>
          <span className="award-post__month">{text.title}</span>
        </header>
        <div className="award-post__placeholder">
          <h3>{text.empty}</h3>
          <p>{text.emptyText}</p>
        </div>
      </article>
    );
  }

  const person = item.player;
  const fullName = `${person.first_name} ${person.last_name}`.trim();
  const team = teams.find((entry) => entry.id === person.team_id);
  const profileHref = `/giocatori/${person.id}`;
  const image = webLink(item.card_image_url);
  const instagram = webLink(item.instagram_url);
  const initials = `${person.first_name[0] ?? ""}${person.last_name[0] ?? ""}`.toUpperCase();

  return (
    <article className="award-post" data-kind={kind}>
      <header className="award-post__head">
        <span className="award-post__badge">{text.badge}</span>
        <span className="award-post__month">{text.title} · {item.month_label}</span>
      </header>
      <a className="award-post__media" href={profileHref} aria-label={`${text.profile}: ${fullName}`}>
        {image ? (
          <img src={image} alt={`${text.title} ${item.month_label}: ${fullName}${team ? " (" + team.name + ")" : ""}`}
            loading="lazy" decoding="async" />
        ) : (
          <span className="award-post__fallback">
            <span className="award-post__initials" aria-hidden="true">{initials}</span>
            <strong><PersonName first={person.first_name} last={person.last_name} /></strong>
            <small>
              {[kind === "staff" ? "Staff" : person.shirt_number != null ? "#" + person.shirt_number : null,
                kind === "player" ? person.position : null, team?.name].filter(Boolean).join(" · ")}
            </small>
          </span>
        )}
      </a>
      <footer className="award-post__actions">
        <a className="award-post__action" href={profileHref}>
          {text.profile} <span aria-hidden="true">↗</span>
        </a>
        {instagram ? (
          <a className="award-post__action award-post__action--instagram" href={instagram} target="_blank" rel="noopener noreferrer"
            aria-label={`Post Instagram originale: ${text.title} ${item.month_label} (si apre in una nuova scheda)`}>
            <FontAwesomeIcon icon={faInstagram} /> Post <span aria-hidden="true">↗</span>
          </a>
        ) : null}
      </footer>
    </article>
  );
}
