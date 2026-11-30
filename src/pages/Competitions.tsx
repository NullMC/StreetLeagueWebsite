import { useEffect, useState } from "react";
import { PageShell } from "../components/PageShell";
import { SectionTitle } from "../components/SectionTitle";
import { EmptyState } from "../components/EmptyState";
import { SponsorWatermarkStrip } from "../components/SponsorWatermarkStrip";
import { getCompetitions } from "../lib/api";
import type { Competition } from "../types";

type CompetitionListing = {
  key: string;
  name: string;
  groupName: string | null;
  competitions: Competition[];
  status: Competition["status"];
};

/** Highlights link of a card (first one set in a group); only web links are ever rendered. */
function highlightsOf(listing: CompetitionListing): string | null {
  for (const competition of listing.competitions) {
    const url = competition.highlights_url?.trim();
    if (url && /^https?:\/\//i.test(url)) return url;
  }
  return null;
}

function buildCompetitionListings(competitions: Competition[]): CompetitionListing[] {
  const groups = new Map<string, CompetitionListing>();

  competitions.forEach((competition) => {
    const groupName = competition.statistics_group?.trim() || null;
    const key = groupName ? `group:${groupName}` : `competition:${competition.id}`;
    const existing = groups.get(key);
    if (existing) {
      existing.competitions.push(competition);
      return;
    }

    groups.set(key, {
      key,
      name: groupName || competition.name,
      groupName,
      competitions: [competition],
      status: competition.status,
    });
  });

  return Array.from(groups.values())
    .map((listing) => ({
      ...listing,
      status: (listing.competitions.some((competition) => competition.status === "active")
        ? "active"
        : listing.competitions.some((competition) => competition.status === "upcoming")
          ? "upcoming"
          : "finished") as Competition["status"],
    }))
    .sort((a, b) =>
      Number(b.status === "active") - Number(a.status === "active") ||
      a.name.localeCompare(b.name, "it"),
    );
}

export default function Competitions() {
  const [items, setItems] = useState<CompetitionListing[]>([]);

  useEffect(() => {
    getCompetitions()
      .then((competitions) => setItems(buildCompetitionListings(competitions)))
      .catch(() => setItems([]));
  }, []);

  return (
    <PageShell>
      <div className="page competitions-page">
        <header className="platform-page-heading">
          <SectionTitle as="h1" title="Competizioni" />
        </header>
        {items.length ? (
          <div className="sl-comp-grid">
            {items.map((listing) => {
              const href = listing.groupName
                ? `/competizioni/gruppo/${encodeURIComponent(listing.groupName)}`
                : `/competizioni/${listing.competitions[0].id}`;
              const highlights = highlightsOf(listing);
              // Two destinations, no nested links: the whole card opens the competition and the
              // Highlights button is a separate link on top (same pattern as Photo Gallery on matches).
              return (
                <article className="sl-comp-card" key={listing.key} data-status={listing.status}>
                  <a className="sl-comp-card__link" href={href} aria-label={`Apri ${listing.name}`} />
                  <div className="sl-comp-card__media" aria-hidden="true">
                    <img loading="lazy" decoding="async" className="sl-comp-card__wordmark" src="/assets/scritta.png" alt="" onError={(event) => { event.currentTarget.style.opacity = "0"; }} />
                    <img loading="lazy" decoding="async" className="sl-comp-card__logo" src="/assets/logo.png" alt="" />
                  </div>
                  <div className="sl-comp-card__body">
                    <span className="sl-comp-card__status">{listing.status}</span>
                    <h3 className="sl-comp-card__title">{listing.name}</h3>
                    <div className="sl-comp-card__footer">
                      <p className="sl-comp-card__season">{listing.competitions[0].season_label || "—"}</p>
                      <div className="sl-comp-card__actions">
                        {highlights ? (
                          <a className="sl-comp-card__highlights" href={highlights} target="_blank" rel="noopener noreferrer"
                            aria-label={`Video highlights: ${listing.name} (si apre in una nuova scheda)`}>
                            <span aria-hidden="true">▶</span> Highlights
                          </a>
                        ) : null}
                        <span className="sl-comp-card__cta" aria-hidden="true">
                          Apri <span>↗</span>
                        </span>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState title="Nessuna competizione disponibile" text="Le competizioni appariranno qui quando saranno registrate nel database." />
        )}
      </div>
      <SponsorWatermarkStrip />
    </PageShell>
  );
}
