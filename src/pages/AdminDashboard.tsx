import { FormEvent, useEffect, useRef, useState } from "react";
import { PageShell } from "../components/PageShell";
import { RichTextEditor } from "../components/RichTextEditor";
import { AdminMatchAwards } from "../components/AdminMatchAwards";
import { AdminMatchReports } from "../components/AdminMatchReports";
import { AdminMediaCleanup } from "../components/AdminMediaCleanup";
import { AdminTopSeven } from "../components/AdminTopSeven";
import { AdminPresidents } from "../components/AdminPresidents";
import { AdminMonthlyRankings } from "../components/AdminMonthlyRankings";
import { AdminPenalties } from "../components/AdminPenalties";
import { MEDIA_PUBLIC_PREFIX, supabase, supabaseConfigured } from "../lib/supabase";
import { ensureFreshAdminSession, getAuthenticatedAdmin, removeUnusedMedia, signInWithAccessCode, uploadMedia, type AdminProfile } from "../lib/admin";
import { getCompetitions, getTeams, getPlayers, getMatches } from "../lib/api";
import type { Competition, Match, Player, Team } from "../types";

type Resource = "competitions" | "teams" | "players" | "matches" | "events" | "mvp" | "player_of_month" | "partners" | "active_collaborations" | "social_contents" | "transfer_market_entries";
type Row = Record<string, any>;
type Lookups = { competitions: Competition[]; teams: Team[]; players: Player[]; matches: Match[] };

type AdminSection = Resource | "match_awards" | "reports" | "media" | "monthly_rankings" | "penalties";

/** Every media URL of the bucket found in a record (single fields and images inside article bodies). */
function mediaUrlsIn(row: Row | undefined): string[] {
  if (!row) return [];
  const urls: string[] = [];
  Object.values(row).forEach((value) => {
    if (typeof value !== "string") return;
    const matches = value.match(/[^"'\s()<>]*\/street-league-media\/[^"'\s()<>?#&]+/g);
    if (matches) urls.push(...matches);
  });
  return urls;
}

const nav: { key: AdminSection; label: string }[] = [
  { key: "competitions", label: "Competizioni" },
  { key: "teams", label: "Squadre" },
  { key: "players", label: "Giocatori" },
  { key: "matches", label: "Partite" },
  { key: "penalties", label: "Penalizzazioni" },
  { key: "reports", label: "Formazioni e referti" },
  { key: "match_awards", label: "Voti portieri e MVP partita" },
  { key: "player_of_month", label: "POTM & Staff del mese" },
  { key: "partners", label: "Sponsor" },
  { key: "active_collaborations", label: "Collab attive" },
  { key: "social_contents", label: "Social / Video" },
  { key: "transfer_market_entries", label: "Calcio mercato" },
  { key: "monthly_rankings", label: "Classifiche mensili" },
  { key: "media", label: "Media e spazio" },
];

/* Raggruppamento della navigazione e testi della barra superiore (solo presentazione). */
const navGroups: { title: string; items: AdminSection[] }[] = [
  { title: "Torneo", items: ["competitions", "teams", "players", "matches", "penalties"] },
  { title: "Match day", items: ["reports", "match_awards"] },
  { title: "Contenuti", items: ["player_of_month", "social_contents", "transfer_market_entries", "monthly_rankings"] },
  { title: "Partner", items: ["partners", "active_collaborations"] },
  { title: "Sistema", items: ["media"] },
];
const sectionInfo: Partial<Record<AdminSection, string>> = {
  competitions: "Stagioni, stato e gruppi di aggregazione delle competizioni.",
  teams: "Squadre iscritte, loghi, colori e competizioni a cui partecipano.",
  players: "Rose, numeri di maglia, ruoli e foto dei giocatori.",
  matches: "Calendario, orari, risultati e gallerie delle partite.",
  penalties: "Punti di penalizzazione alle squadre iscritte alle competizioni attive, sottratti dalla classifica.",
  player_of_month: "Top 7 del mese, POTM e Staff del mese con le card pubblicate.",
  monthly_rankings: "Classifiche delle statistiche calcolate sul solo mese scelto, da scaricare per il grafico. Uso interno.",
  partners: "Sponsor mostrati nella pagina partner.",
  active_collaborations: "Collaborazioni attive con volantino e CTA.",
  social_contents: "Video, post e articoli in evidenza.",
  transfer_market_entries: "Slot del calciomercato per ogni squadra.",
  media: "File caricati nello storage: ricerca e rimozione delle immagini non più usate.",
};
const roleLabels: Record<string, string> = { super_admin: "Super admin", admin: "Admin", operator: "Operatore" };
const navIcons: Record<AdminSection, string> = {
  competitions: "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 3M17 6h3a3 3 0 0 1-3 3",
  teams: "M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6l-8-3Z",
  players: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0",
  matches: "M4 6h16v14H4zM4 10h16M9 3v4M15 3v4",
  reports: "M9 4h6M8 4H6v17h12V4h-2M9 11h6M9 15h4",
  match_awards: "M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.3 6.8 19.1l1-5.8L3.5 9.2l5.9-.9L12 3Z",
  player_of_month: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM8.5 14 7 21l5-3 5 3-1.5-7",
  partners: "M3 12l4-4 5 5 5-5 4 4-9 9-9-9Z",
  active_collaborations: "M8 12h8M12 8v8M4 4h16v16H4z",
  social_contents: "M5 4h14v16H5zM10 9l5 3-5 3V9Z",
  media: "M4 5h16v14H4zM4 15l4-4 4 4 3-3 5 5M15 9.5a1.5 1.5 0 1 0 0-.01",
  transfer_market_entries: "M7 7h13l-3-3M17 17H4l3 3",
  monthly_rankings: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  penalties: "M12 3 2 20h20L12 3ZM12 10v4M12 17h.01",
  events: "", mvp: "",
};
function NavIcon({ section }: { section: AdminSection }) {
  return (
    <svg className="sl-admin__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={navIcons[section]} />
    </svg>
  );
}

const labels: Record<Resource, string> = {
  competitions: "Competizioni", teams: "Squadre", players: "Giocatori", matches: "Partite",
  events: "Eventi", mvp: "MVP", player_of_month: "POTM & Staff del mese",
  partners: "Sponsor", active_collaborations: "Collab attive", social_contents: "Social / Video", transfer_market_entries: "Calcio mercato",
};
const tables: Record<Resource, string> = {
  competitions: "competitions", teams: "teams", players: "players", matches: "matches",
  events: "match_events", mvp: "match_mvp", player_of_month: "player_of_month",
  partners: "partners", active_collaborations: "active_collaborations", social_contents: "social_contents", transfer_market_entries: "transfer_market_entries",
};
const keys: Record<Resource, string> = {
  competitions: "id", teams: "id", players: "id", matches: "id", events: "id", mvp: "match_id",
  player_of_month: "id", partners: "id", active_collaborations: "id", social_contents: "id", transfer_market_entries: "id",
};
const fields: Record<Resource, string[]> = {
  competitions: ["name", "slug", "status", "season_label", "start_date", "end_date", "statistics_group"],
  teams: ["competition_ids", "name", "slug", "accent_hex", "logo_url"],
  players: ["team_id", "first_name", "last_name", "shirt_number", "position", "profile_image_url", "bg_less_image_url"],
  matches: ["competition_id", "home_team_id", "away_team_id", "matchday", "kickoff_at", "status", "home_score", "away_score", "venue", "photo_drive_url", "video_url"],
  events: ["match_id", "player_id", "related_player_id", "event_type", "minute", "note"],
  mvp: ["match_id", "player_id"],
  player_of_month: ["award_type", "player_id", "card_image_url", "instagram_url", "month_label", "note", "published_at"],
  partners: ["name", "logo_url", "activity_image_url", "description", "website_url", "sort_order"],
  active_collaborations: ["title", "description", "flyer_url", "cta_url", "sort_order"],
  social_contents: ["platform", "title", "sort_order", "description", "article_body", "thumbnail_url", "content_url", "published_at"],
  transfer_market_entries: ["team_id", "slot_number", "player_id", "external_first_name", "external_last_name", "external_position", "external_shirt_number", "external_photo_url", "notes"],
};
const required: Record<Resource, string[]> = {
  competitions: ["name", "slug", "status"], teams: ["competition_ids", "name", "slug"], players: ["team_id", "first_name", "last_name"],
  matches: ["competition_id", "home_team_id", "away_team_id", "kickoff_at", "status"], events: ["match_id", "event_type"],
  mvp: ["match_id", "player_id"],
  player_of_month: ["award_type", "player_id", "month_label", "published_at"], partners: ["name", "logo_url", "description", "website_url"],
  active_collaborations: ["title", "description"], social_contents: ["platform", "title", "article_body", "content_url", "sort_order"],
  transfer_market_entries: ["team_id", "slot_number"],
};
const fieldLabels: Record<string, string> = {
  name: "Nome", slug: "Slug", status: "Stato", season_label: "Stagione", start_date: "Data inizio", end_date: "Data fine",
  logo_url: "Logo", competition_id: "Competizione", competition_ids: "Competizioni", accent_hex: "Colore accent",
  team_id: "Squadra", first_name: "Nome", last_name: "Cognome", shirt_number: "Numero", position: "Ruolo", profile_image_url: "Immagine profilo", bg_less_image_url: "Immagine sfondo",
  home_team_id: "Squadra casa", away_team_id: "Squadra ospite", matchday: "Giornata", kickoff_at: "Inizio", home_score: "Gol casa", away_score: "Gol ospite", venue: "Campo",
  match_id: "Partita", player_id: "Giocatore", related_player_id: "Giocatore correlato", event_type: "Tipo evento", minute: "Minuto", note: "Nota",
  photo_drive_url: "Link Photo Gallery (qualsiasi piattaforma)", video_url: "Link video integrale della partita (YouTube o altra piattaforma)", instagram_url: "Link al post Instagram originale", article_body: "Corpo completo dell’articolo", award_type: "Riconoscimento", card_image_url: "Grafica del post (mostrata intera in home)", activity_image_url: "Immagine attività / copertina sponsor", website_url: "Sito web", sort_order: "Ordine di visualizzazione", platform: "Piattaforma", title: "Titolo", description: "Descrizione", thumbnail_url: "Anteprima", content_url: "URL contenuto", published_at: "Pubblicato", flyer_url: "Volantino", cta_url: "URL CTA", month_label: "Mese", statistics_group: "Gruppo competizioni (aggregazione)", slot_number: "Slot (1-6)", external_first_name: "Nome giocatore esterno", external_last_name: "Cognome giocatore esterno", external_position: "Ruolo giocatore esterno", external_shirt_number: "Numero maglia", external_photo_url: "Foto giocatore esterno", notes: "Nota mercato",
};
const options: Record<string, string[]> = {
  competitionStatus: ["upcoming", "active", "finished"], matchStatus: ["scheduled", "live", "finished", "postponed"], platform: ["youtube", "instagram", "tiktok"], award_type: ["player", "staff"], event_type: ["goal", "assist", "yellow_card", "red_card", "substitution", "foul", "presidential_penalty", "other"],
};

function labelize(v: string) { return fieldLabels[v] ?? v.replaceAll("_", " ").replace(/\b\w/g, (x) => x.toUpperCase()); }
function defaults(resource: Resource): Row {
  return Object.fromEntries(
    fields[resource].map((f) => [
      f,
      f === "competition_ids"
        ? []
        : f === "slot_number"
          ? 1
          : f === "award_type"
          ? "player"
          : f === "sort_order"
            ? 0
            : f === "status"
              ? resource === "competitions"
                ? "upcoming"
                : "scheduled"
              : "",
    ]),
  );
}
function localDate(value: unknown) { if (!value) return ""; const d = new Date(String(value)); if (Number.isNaN(d.getTime())) return ""; const off = d.getTimezoneOffset(); return new Date(d.getTime() - off * 60000).toISOString().slice(0, 16); }
function toIso(value: string) { if (!value) return null; const d = new Date(value); if (Number.isNaN(d.getTime())) throw new Error("Data/ora non valida."); return d.toISOString(); }
function errorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return fallback;
}
/** Calciomercato: slots already used by a team (slot number -> player), ignoring the record being edited. */
function occupiedSlots(rows: Row[], teamId: unknown, editingId: string | null, players: Player[] = []): Map<number, string> {
  const taken = new Map<number, string>();
  if (!teamId) return taken;
  rows.forEach((row) => {
    if (row.team_id !== teamId || String(row.id) === editingId) return;
    const player = players.find((entry) => entry.id === row.player_id);
    const name = player
      ? player.first_name + " " + player.last_name
      : [row.external_first_name, row.external_last_name].filter(Boolean).join(" ");
    taken.set(Number(row.slot_number), name || "un giocatore");
  });
  return taken;
}

async function readRows(resource: Resource): Promise<Row[]> {
  if (!supabase) return [];
  await ensureFreshAdminSession();
  if (resource === "teams") {
    const { data, error } = await supabase
      .from("teams")
      .select("*, competition_teams(competition_id)")
      .order("name");
    if (error) throw error;
    return (data ?? []).map((team) => ({
      ...team,
      competition_ids: Array.isArray(team.competition_teams)
        ? team.competition_teams.map((membership: { competition_id: string }) => membership.competition_id)
        : [],
    }));
  }
  if (resource === "social_contents") {
    const { data, error } = await supabase.from("social_contents").select("*")
      .order("sort_order", { ascending: true })
      .order("published_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Row[];
  }
  const { data, error } = await supabase
    .from(tables[resource])
    .select("*")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as Row[];
}
function relationOptions(field: string, resource: Resource, form: Row, l: Lookups) {
  if (field === "competition_id") return l.competitions.map((x) => ({ id: x.id, label: x.name }));
  if (field === "team_id") return l.teams.map((x) => ({ id: x.id, label: x.name }));
  if (field === "home_team_id" || field === "away_team_id") return l.teams.filter((x) => !form.competition_id || x.competition_ids?.includes(String(form.competition_id))).map((x) => ({ id: x.id, label: x.name }));
  if (field === "match_id") return l.matches.map((match) => ({
    id: match.id,
    label: readableMatchLabel(match, l),
  }));
  if (field === "player_id" || field === "related_player_id") { let ps = l.players; if (resource === "transfer_market_entries") ps = ps.filter((p) => p.role?.trim().toUpperCase() !== "STAFF" && p.position?.trim().toUpperCase() !== "STAFF"); if (["events", "mvp"].includes(resource) && form.match_id) { const m = l.matches.find((x) => x.id === form.match_id); const ids = m ? [m.home_team_id, m.away_team_id] : []; ps = ps.filter((p) => ids.includes(p.team_id)); } if (resource === "events" && field === "player_id" && form.event_type === "presidential_penalty") ps = ps.filter((p) => p.role?.trim().toUpperCase() === "STAFF" || p.position?.trim().toUpperCase() === "STAFF"); if (resource === "player_of_month" && field === "player_id") { const isStaff = (p: Player) => p.role?.trim().toUpperCase() === "STAFF" || p.position?.trim().toUpperCase() === "STAFF"; ps = ps.filter((p) => form.award_type === "staff" ? isStaff(p) : !isStaff(p)); } return ps.map((p) => ({ id: p.id, label: `#${p.shirt_number ?? "—"} ${p.first_name} ${p.last_name}` })); }
  return [];
}
function sanitize(resource: Resource, source: Row) {
  const out: Row = {};
  for (const f of fields[resource]) {
    if (f === "competition_ids") continue;
    let v = source[f];
    if (f === "kickoff_at" || f === "published_at") {
      v = v === "" || v == null ? null : toIso(String(v));
    } else if (f === "video_url" || f === "instagram_url") {
      v = typeof v === "string" && v.trim() ? v.trim() : null;
    } else if (v === "") {
      v = null;
    }
    if (
      ["shirt_number", "home_score", "away_score", "minute", "sort_order", "slot_number", "external_shirt_number"].includes(f) &&
      v != null
    ) {
      v = Number(v);
    }
    // Links copied from the public site (/media/ proxy) are saved as the original Supabase link.
    if (typeof v === "string" && MEDIA_PUBLIC_PREFIX && typeof window !== "undefined") {
      v = v.split(window.location.origin + "/media/").join(MEDIA_PUBLIC_PREFIX);
    }
    out[f] = v;
  }
  return out;
}
function validate(resource: Resource, payload: Row, l: Lookups) {
  for (const f of required[resource]) if (payload[f] == null || payload[f] === "") throw new Error(`${labelize(f)} è obbligatorio.`);
  if (["shirt_number", "home_score", "away_score", "minute", "sort_order", "external_shirt_number"].some((f) => payload[f] != null && Number(payload[f]) < 0)) throw new Error("I valori numerici non possono essere negativi.");
  if (resource === "player_of_month" && payload.instagram_url != null &&
    (!/^https?:\/\/\S+$/i.test(String(payload.instagram_url)) || String(payload.instagram_url).length > 500)) {
    throw new Error("Il link al post Instagram deve essere un indirizzo web completo (https://www.instagram.com/p/…).");
  }
  if (resource === "matches" && payload.video_url != null &&
    (!/^https?:\/\/\S+$/i.test(String(payload.video_url)) || String(payload.video_url).length > 500)) {
    throw new Error("Il link del video integrale deve essere un indirizzo web completo (https://…), ad esempio il link del video YouTube.");
  }
  if (resource === "social_contents" && (!Number.isSafeInteger(payload.sort_order) || payload.sort_order < 0)) {
    throw new Error("L'ordine di visualizzazione deve essere un numero intero maggiore o uguale a zero.");
  }
  if (resource === "teams") {
    const competitionIds = payload.competition_ids;
    if (!Array.isArray(competitionIds) || competitionIds.length === 0) {
      throw new Error("Seleziona almeno una competizione per la squadra.");
    }
    if (competitionIds.some((id) => !l.competitions.some((competition) => competition.id === id))) {
      throw new Error("Una o più competizioni selezionate non sono valide.");
    }
  }
  if (resource === "transfer_market_entries") {
    const team = l.teams.find((x) => x.id === payload.team_id);
    if (!team) throw new Error("Seleziona una squadra valida.");
    const slot = Number(payload.slot_number);
    if (!Number.isInteger(slot) || slot < 1 || slot > 6) throw new Error("Seleziona uno slot compreso tra 1 e 6.");
    if (payload.player_id) {
      const player = l.players.find((x) => x.id === payload.player_id);
      if (!player || player.role?.trim().toUpperCase() === "STAFF" || player.position?.trim().toUpperCase() === "STAFF") throw new Error("Seleziona un giocatore valido, non un membro dello staff.");
    } else if (!String(payload.external_first_name ?? "").trim() || !String(payload.external_last_name ?? "").trim()) {
      throw new Error("Seleziona un giocatore registrato oppure inserisci nome e cognome del giocatore esterno.");
    }
  }
  if (resource === "matches") {
    const c = l.competitions.find((x) => x.id === payload.competition_id);
    const h = l.teams.find((x) => x.id === payload.home_team_id);
    const a = l.teams.find((x) => x.id === payload.away_team_id);
    if (!c || !h || !a) throw new Error("Competizione o squadre non valide.");
    if (!h.competition_ids?.includes(c.id) || !a.competition_ids?.includes(c.id)) {
      throw new Error("Casa e ospite devono partecipare alla competizione selezionata.");
    }
    if (h.id === a.id) throw new Error("Le squadre devono essere diverse.");
  }
  if (resource === "events" && (!Number.isInteger(Number(payload.minute)) ||
    Number(payload.minute) < 1 || Number(payload.minute) > 50)) {
    throw new Error("Il minuto degli eventi deve essere compreso tra 1 e 50.");
  }
  if (resource === "events" && payload.event_type === "presidential_penalty") { const player = l.players.find((x) => x.id === payload.player_id); if (!player || (player.role?.trim().toUpperCase() !== "STAFF" && player.position?.trim().toUpperCase() !== "STAFF")) throw new Error("Per un rigore presidenziale devi selezionare un giocatore con ruolo STAFF."); }
  if (resource === "player_of_month") {
    const selected = l.players.find((x) => x.id === payload.player_id);
    if (!selected) throw new Error("Il giocatore selezionato non esiste.");
    const isStaff = selected.role?.trim().toUpperCase() === "STAFF" || selected.position?.trim().toUpperCase() === "STAFF";
    if (payload.award_type === "staff" && !isStaff) throw new Error("Per il riconoscimento Staff del mese seleziona una persona con ruolo STAFF.");
    if (payload.award_type === "player" && isStaff) throw new Error("Per il POTM seleziona un giocatore, non un membro STAFF.");
  }
  if (resource === "active_collaborations" && payload.cta_url) { try { const parsed = new URL(String(payload.cta_url)); if (!/^https?:$/.test(parsed.protocol)) throw new Error(); } catch { throw new Error("URL CTA non valido: usa un link http:// o https://."); } }
  for (const field of ["website_url", "content_url", "logo_url", "profile_image_url", "bg_less_image_url", "thumbnail_url", "flyer_url", "cta_url", "card_image_url", "activity_image_url", "external_photo_url"]) { const value = payload[field]; if (value) { try { const parsed = new URL(String(value)); if (!/^https?:$/.test(parsed.protocol)) throw new Error(); } catch { throw new Error(`${labelize(field)} non valido: usa un link http:// o https://.`); } } }
  if (resource === "teams" && payload.accent_hex) { if (!/^#[0-9a-f]{6}$/i.test(String(payload.accent_hex))) throw new Error("Colore accent non valido: usa il formato #RRGGBB."); }
}
/** Display human-readable names while keeping database UUIDs as the actual field values.
 * This resolver is shared by the table, confirmation dialogs, search and selectors.
 */
function readableTeamName(id: unknown, lookups: Lookups): string {
  if (!id) return "—";
  return lookups.teams.find((team) => team.id === id)?.name || "Squadra non disponibile";
}

function readableCompetitionName(id: unknown, lookups: Lookups): string {
  if (!id) return "—";
  return lookups.competitions.find((competition) => competition.id === id)?.name || "Competizione non disponibile";
}

function readablePlayerName(id: unknown, lookups: Lookups): string {
  if (!id) return "—";
  const player = lookups.players.find((entry) => entry.id === id);
  return player ? `#${player.shirt_number ?? "—"} ${player.first_name} ${player.last_name}` : "Giocatore non disponibile";
}

function readableMatchLabel(match: Match, lookups: Lookups): string {
  const fixture = `${readableTeamName(match.home_team_id, lookups)} – ${readableTeamName(match.away_team_id, lookups)}`;
  const competition = readableCompetitionName(match.competition_id, lookups);
  const matchday = match.matchday?.trim() || "Giornata non assegnata";
  const matchTime = match.kickoff_at && !Number.isNaN(Date.parse(match.kickoff_at))
    ? new Date(match.kickoff_at).toLocaleDateString("it-IT")
    : "";
  return [fixture, competition, matchday, matchTime].filter(Boolean).join(" · ");
}

function readableRelation(field: string, id: unknown, lookups: Lookups): string | null {
  switch (field) {
    case "team_id":
    case "home_team_id":
    case "away_team_id":
      return readableTeamName(id, lookups);
    case "competition_id":
      return readableCompetitionName(id, lookups);
    case "player_id":
    case "related_player_id":
      return readablePlayerName(id, lookups);
    case "match_id": {
      if (!id) return "—";
      const match = lookups.matches.find((entry) => entry.id === id);
      return match ? readableMatchLabel(match, lookups) : "Partita non disponibile";
    }
    default:
      return null;
  }
}

function displayCellValue(resource: Resource, field: string, row: Row, lookups: Lookups): string {
  if (field === "competition_ids") {
    const ids = Array.isArray(row[field]) ? row[field] as string[] : [];
    return ids.length
      ? ids.map((id) => readableCompetitionName(id, lookups)).join(", ")
      : "—";
  }
  if (resource === "player_of_month" && field === "award_type") {
    return row.award_type === "staff" ? "Staff del mese" : "POTM";
  }
  if (resource === "transfer_market_entries" && field === "player_id" && !row.player_id) {
    return [row.external_first_name, row.external_last_name].filter(Boolean).join(" ") || "Giocatore esterno";
  }
  return readableRelation(field, row[field], lookups) ?? String(row[field] ?? "—");
}

function rowLabel(resource: Resource, row: Row, lookups: Lookups): string {
  if (["competitions", "teams"].includes(resource)) return String(row.name ?? resource);
  if (resource === "players") return `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim();
  if (resource === "matches") {
    const match = lookups.matches.find((item) => item.id === row.id);
    return match
      ? readableMatchLabel(match, lookups)
      : `${readableTeamName(row.home_team_id, lookups)} – ${readableTeamName(row.away_team_id, lookups)}`;
  }
  if (resource === "events") return `${readableRelation("match_id", row.match_id, lookups)} / ${readablePlayerName(row.player_id, lookups)}`;
  if (resource === "mvp") return `MVP · ${readableRelation("match_id", row.match_id, lookups)} / ${readablePlayerName(row.player_id, lookups)}`;
  if (resource === "player_of_month") {
    const kind = row.award_type === "staff" ? "Staff del mese" : "POTM";
    return `${kind} · ${row.month_label ?? ""} / ${readablePlayerName(row.player_id, lookups)}`;
  }
  if (resource === "transfer_market_entries") {
    const name = row.player_id
      ? readablePlayerName(row.player_id, lookups)
      : [row.external_first_name, row.external_last_name].filter(Boolean).join(" ");
    return `${readableTeamName(row.team_id, lookups)} · Slot ${row.slot_number} / ${name || "Giocatore esterno"}`;
  }
  if (resource === "active_collaborations") return String(row.title ?? "Collaborazione");
  return String(row.title ?? row.name ?? resource);
}

/**
 * Filters of the Partite table: competition, matchday, status and team, to find quickly the
 * matches to update after play.
 */
type MatchFilters = { competition: string; matchday: string; status: string; team: string };
const NO_MATCH_FILTERS: MatchFilters = { competition: "", matchday: "", status: "", team: "" };
const NO_MATCHDAY = "__none__";
const matchStatusLabels: Record<string, string> = {
  scheduled: "In programma", live: "In corso", finished: "Terminata", postponed: "Rinviata",
};
const matchdayOf = (match: Row) => String(match.matchday ?? "").trim() || NO_MATCHDAY;
const matchdayLabel = (day: string) => day === NO_MATCHDAY ? "Senza giornata" : /^\d+$/.test(day) ? `Giornata ${day}` : day;
function passesMatchFilters(match: Row, f: MatchFilters, ignore?: keyof MatchFilters) {
  if (ignore !== "competition" && f.competition && match.competition_id !== f.competition) return false;
  if (ignore !== "matchday" && f.matchday && matchdayOf(match) !== f.matchday) return false;
  if (ignore !== "status" && f.status && match.status !== f.status) return false;
  if (ignore !== "team" && f.team && match.home_team_id !== f.team && match.away_team_id !== f.team) return false;
  return true;
}

function normalizeSearch(value: unknown) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("it-IT");
}
function searchableRowText(resource: Resource, row: Row, l: Lookups) {
  const values = fields[resource].flatMap((field) => [
    String(row[field] ?? ""),
    displayCellValue(resource, field, row, l),
  ]);
  values.push(rowLabel(resource, row, l));
  const extras: string[] = [];
  const team = row.team_id ? l.teams.find((x) => x.id === row.team_id) : undefined;
  const competition = row.competition_id ? l.competitions.find((x) => x.id === row.competition_id) : undefined;
  const player = row.player_id ? l.players.find((x) => x.id === row.player_id) : undefined;
  const relatedPlayer = row.related_player_id ? l.players.find((x) => x.id === row.related_player_id) : undefined;
  const match = row.match_id ? l.matches.find((x) => x.id === row.match_id) : undefined;

  if (team) extras.push(team.name, team.slug);
  if (resource === "teams" && Array.isArray(row.competition_ids)) {
    row.competition_ids.forEach((id) => {
      const selected = l.competitions.find((x) => x.id === id);
      if (selected) extras.push(selected.name, selected.slug);
    });
  }
  if (competition) extras.push(competition.name, competition.slug);
  if (player) extras.push(player.first_name, player.last_name, String(player.shirt_number ?? ""));
  if (relatedPlayer) extras.push(relatedPlayer.first_name, relatedPlayer.last_name, String(relatedPlayer.shirt_number ?? ""));
  if (match) {
    const home = l.teams.find((x) => x.id === match.home_team_id);
    const away = l.teams.find((x) => x.id === match.away_team_id);
    const relatedCompetition = l.competitions.find((x) => x.id === match.competition_id);
    extras.push(
      home?.name ?? "",
      home?.slug ?? "",
      away?.name ?? "",
      away?.slug ?? "",
      relatedCompetition?.name ?? "",
      relatedCompetition?.slug ?? "",
      String(match.matchday ?? ""),
      String(match.venue ?? ""),
    );
  }
  if (row.home_team_id) {
    const home = l.teams.find((x) => x.id === row.home_team_id);
    if (home) extras.push(home.name, home.slug);
  }
  if (row.away_team_id) {
    const away = l.teams.find((x) => x.id === row.away_team_id);
    if (away) extras.push(away.name, away.slug);
  }

  return normalizeSearch([...values, ...extras].join(" "));
}

function Crud({ resource, profile }: { resource: Resource; profile: AdminProfile }) {
  const [transferSearch, setTransferSearch] = useState("");
  // Kept while moving between sections, so the Partite view is the same when coming back.
  const [matchFilters, setMatchFilters] = useState<MatchFilters>(NO_MATCH_FILTERS);
  const [rows, setRows] = useState<Row[]>([]); const [form, setForm] = useState<Row>(() => defaults(resource)); const [editing, setEditing] = useState<string | null>(null); const [loading, setLoading] = useState(true); const [message, setMessage] = useState(""); const [searchTerm, setSearchTerm] = useState(""); const [uploadingField, setUploadingField] = useState<string | null>(null); const [lookups, setLookups] = useState<Lookups>({ competitions: [], teams: [], players: [], matches: [] }); const [lookupsLoading, setLookupsLoading] = useState(true); const [lookupsError, setLookupsError] = useState("");
  const canWrite = profile.role === "super_admin" || profile.role === "admin" || (profile.role === "operator" && ["matches", "events", "mvp"].includes(resource));
  // Files uploaded in this form but not saved yet: removed if the form is cancelled or the file is replaced.
  const pendingUploads = useRef<string[]>([]);
  const cleanupMedia = (urls: string[]) => { if (urls.length) void removeUnusedMedia(urls); };
  const refresh = async () => { setLoading(true); try { setRows(await readRows(resource)); } catch (e) { setMessage(errorMessage(e, "Errore di caricamento.")); } finally { setLoading(false); } };
  useEffect(() => { setForm(defaults(resource)); setEditing(null); setMessage(""); setSearchTerm(""); void refresh(); }, [resource]);
  const refreshLookups = async () => {
    const [competitions, teams, players, matches] = await Promise.all([
      getCompetitions(), getTeams(), getPlayers(), getMatches(),
    ]);
    setLookups({ competitions, teams, players, matches });
  };
  useEffect(() => {
    let active = true;
    setLookupsLoading(true);
    setLookupsError("");
    void Promise.all([getCompetitions(), getTeams(), getPlayers(), getMatches()])
      .then(([competitions, teams, players, matches]) => {
        if (active) setLookups({ competitions, teams, players, matches });
      })
      .catch((cause) => { if (active) setLookupsError(errorMessage(cause, "Impossibile caricare i nomi collegati.")); })
      .finally(() => { if (active) setLookupsLoading(false); });
    return () => { active = false; };
  }, [resource]);
  const setField = (f: string, v: unknown) => { if (f === "award_type" && resource === "player_of_month") setTransferSearch(""); setFormField(f, v); };
  const setFormField = (f: string, v: unknown) => setForm((p) => ({ ...p, [f]: v, ...(f === "award_type" && resource === "player_of_month" ? { player_id: "" } : {}), ...(f === "competition_id" ? { home_team_id: "", away_team_id: "", ...(resource === "transfer_market_entries" ? { team_id: "" } : {}) } : {}), ...(resource === "transfer_market_entries" && f === "team_id" ? { slot_number: (() => { const taken = occupiedSlots(rows, v, editing); const current = Number(p.slot_number); return v && !taken.has(current) && current ? current : [1, 2, 3, 4, 5, 6].find((slot) => !taken.has(slot)) ?? ""; })() } : {}), ...(resource === "transfer_market_entries" && f === "player_id" && v ? { external_first_name: "", external_last_name: "", external_position: "", external_shirt_number: "", external_photo_url: "" } : {}), ...(f === "match_id" ? { team_id: "", player_id: "", related_player_id: "" } : {}) }));
  const edit = (r: Row) => { const n = { ...r }; setEditing(String(r[keys[resource]])); if (n.kickoff_at) n.kickoff_at = localDate(n.kickoff_at); if (n.published_at) n.published_at = localDate(n.published_at); setForm(n); setMessage(""); window.scrollTo({ top: 120, behavior: "smooth" }); };
  const cancelEdit = () => { setTransferSearch(""); cleanupMedia(pendingUploads.current); pendingUploads.current = []; setEditing(null); setForm(defaults(resource)); setMessage(""); };
  const uploadFor = async (field: string, file: File) => { if (!canWrite || !file) return; setUploadingField(field); setMessage(""); try { const folder = field === "activity_image_url" ? "partners/activity" : field === "card_image_url" ? "awards" : field === "external_photo_url" ? "players/market" : field === "flyer_url" ? "collaborations" : field.includes("logo") ? "logos" : field.includes("bg_less") ? "players/bg-less" : field.includes("profile") ? "players/profile" : field.includes("thumbnail") ? "social" : "media"; const url = await uploadMedia(file, folder); const previous = form[field]; if (typeof previous === "string" && pendingUploads.current.includes(previous)) { pendingUploads.current = pendingUploads.current.filter((entry) => entry !== previous); cleanupMedia([previous]); } pendingUploads.current.push(url); setForm((p) => ({ ...p, [field]: url })); setMessage("File caricato. Salva il record per applicare l'URL."); } catch (e) { setMessage(errorMessage(e, "Upload non riuscito.")); } finally { setUploadingField(null); } };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !canWrite) return;
    setMessage("");
    try {
      await ensureFreshAdminSession();
      const p = sanitize(resource, form);
      if (resource === "transfer_market_entries") {
        if (p.player_id) {
          ["external_first_name", "external_last_name", "external_position", "external_shirt_number", "external_photo_url"].forEach((field) => { p[field] = null; });
        } else {
          p.player_id = null;
        }
      }
      if (resource === "partners" && !editing) p.tier = "gold";
      // Record as it was before saving: its replaced images are deleted once nothing uses them.
      const previousRow = editing
        ? rows.find((row) => String(row[keys[resource]]) === editing)
        : resource === "player_of_month"
          ? rows.find((row) => row.month_label === p.month_label && row.award_type === p.award_type)
          : undefined;
      validate(resource, { ...p, ...(resource === "teams" ? { competition_ids: form.competition_ids } : {}) }, lookups);

      if (resource === "players" && !editing) {
        if (p.profile_image_url == null) delete p.profile_image_url;
        if (p.bg_less_image_url == null) delete p.bg_less_image_url;
      }

      if (resource === "teams") {
        const competitionIds = Array.isArray(form.competition_ids)
          ? form.competition_ids.map(String)
          : [];

        let teamId = editing;
        if (editing) {
          const { error } = await supabase
            .from("teams")
            .update(p)
            .eq("id", editing);
          if (error) throw error;
        } else {
          const { data, error } = await supabase
            .from("teams")
            .insert(p)
            .select("id")
            .single();
          if (error) throw error;
          teamId = data.id;
        }

        const { error: membershipError } = await supabase.rpc(
          "set_team_competitions",
          {
            p_team_id: teamId,
            p_competition_ids: competitionIds,
          },
        );
        if (membershipError) throw membershipError;
      } else {
        const q = supabase.from(tables[resource]);
        const result = editing
          ? await q.update(p).eq(keys[resource], editing)
          : resource === "mvp"
            ? await q.upsert(p, { onConflict: "match_id" })
            : resource === "player_of_month"
              ? await q.upsert(p, { onConflict: "month_label,award_type" })
              : await q.insert(p);
        if (result.error) throw result.error;
      }

      setMessage(editing ? "Record aggiornato." : "Record creato.");
      cleanupMedia([...mediaUrlsIn(previousRow), ...pendingUploads.current]);
      pendingUploads.current = [];
      setEditing(null);
      setForm(defaults(resource));
      await refresh();
      try { await refreshLookups(); }
      catch (cause) { setLookupsError(errorMessage(cause, "Impossibile aggiornare i nomi collegati.")); }
    } catch (e) {
      setMessage(errorMessage(e, "Operazione non riuscita."));
    }
  };
  const remove = async (r: Row) => { if (!supabase || !canWrite) return; const k = r[keys[resource]]; if (!k || !confirm(`Eliminare ${rowLabel(resource, r, lookups)}?`)) return; try { await ensureFreshAdminSession(); const { error } = await supabase.from(tables[resource]).delete().eq(keys[resource], k); if (error) throw error; cleanupMedia([...mediaUrlsIn(r), ...(resource === "teams" ? lookups.players.filter((player) => player.team_id === k).flatMap((player) => mediaUrlsIn(player)) : [])]); setMessage("Record eliminato."); await refresh(); try { await refreshLookups(); } catch (cause) { setLookupsError(errorMessage(cause, "Impossibile aggiornare i nomi collegati.")); } } catch (e) { setMessage(errorMessage(e, "Eliminazione non riuscita.")); } }; const normalizedSearch = normalizeSearch(searchTerm.trim());
  const usesMatchFilters = resource === "matches";
  const matchFiltersActive = usesMatchFilters && Object.values(matchFilters).some(Boolean);
  // Matchday, status and team lists follow the other filters, so only combinations with at least one match are offered.
  const optionMatches = (ignore: keyof MatchFilters) => rows.filter((match) => passesMatchFilters(match, matchFilters, ignore));
  const competitionOptions = usesMatchFilters ? lookups.competitions.filter((competition) => rows.some((match) => match.competition_id === competition.id))
    .sort((a, b) => a.name.localeCompare(b.name, "it", { numeric: true })) : [];
  const matchdayOptions = usesMatchFilters ? [...new Set(optionMatches("matchday").map(matchdayOf))]
    .sort((a, b) => a === NO_MATCHDAY ? 1 : b === NO_MATCHDAY ? -1 : a.localeCompare(b, "it", { numeric: true })) : [];
  const statusOptions = usesMatchFilters ? options.matchStatus.filter((status) => optionMatches("status").some((match) => match.status === status)) : [];
  const teamOptions = usesMatchFilters ? (() => {
    const ids = new Set(optionMatches("team").flatMap((match) => [match.home_team_id, match.away_team_id]));
    return lookups.teams.filter((team) => ids.has(team.id)).sort((a, b) => a.name.localeCompare(b.name, "it"));
  })() : [];
  const setMatchFilter = (key: keyof MatchFilters, value: string) => setMatchFilters((current) => ({ ...current, [key]: value }));
  const byFilters = matchFiltersActive ? rows.filter((r) => passesMatchFilters(r, matchFilters)) : rows;
  const searchedRows = normalizedSearch ? byFilters.filter((r) => searchableRowText(resource, r, lookups).includes(normalizedSearch)) : byFilters;
  // Filtered matches in calendar order (kick-off), the order in which they are updated after play.
  const kickoffTime = (r: Row) => r.kickoff_at ? new Date(String(r.kickoff_at)).getTime() : Number.MAX_SAFE_INTEGER;
  const filteredRows = matchFiltersActive ? [...searchedRows].sort((a, b) => kickoffTime(a) - kickoffTime(b)) : searchedRows;
  const narrowed = Boolean(normalizedSearch) || matchFiltersActive;
  const render = (f: string) => {
    const v = form[f];
    if (f === "competition_ids") {
      const selected = Array.isArray(v) ? v.map(String) : [];
      const size = Math.min(6, Math.max(3, lookups.competitions.length));
      return (
        <select
          multiple
          size={size}
          value={selected}
          onChange={(e) =>
            setField(
              f,
              Array.from(e.currentTarget.selectedOptions, (option) => option.value),
            )
          }
          required
          aria-label="Seleziona una o più competizioni"
        >
          {lookups.competitions.map((competition) => (
            <option key={competition.id} value={competition.id}>
              {competition.name}
            </option>
          ))}
        </select>
      );
    }
    if (f === "sort_order" && resource === "social_contents") {
      return <>
        <input
          type="number"
          min={0}
          step={1}
          required
          value={String(v ?? 0)}
          onChange={(event) => setField(f, event.target.value)}
          aria-describedby="social-content-order-help"
        />
        <small className="admin-help-text" id="social-content-order-help">
          0 = prima posizione. Numeri più alti vengono mostrati dopo.
          A parità di numero, precede l'articolo con data di pubblicazione più recente.
        </small>
      </>;
    }
    if (f === "player_id" && resource === "player_of_month") {
      // Search by name, surname, number or team; the first match is picked while typing.
      const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
      const teamOf = (id: string) => lookups.teams.find((team) => team.id === id)?.name ?? "Senza squadra";
      const staffAward = form.award_type === "staff";
      const isStaffMember = (p: Player) => p.role?.trim().toUpperCase() === "STAFF" || p.position?.trim().toUpperCase() === "STAFF";
      const candidates = lookups.players
        .filter((p) => staffAward ? isStaffMember(p) : !isStaffMember(p))
        .sort((a, b) => (a.last_name + " " + a.first_name).localeCompare(b.last_name + " " + b.first_name, "it"));
      const matches = (p: Player, query: string) => {
        const q = fold(query).replace(/^#/, "");
        if (!q) return true;
        const text = fold(p.first_name + " " + p.last_name + " " + p.last_name + " " + p.first_name + " " + teamOf(p.team_id));
        return text.includes(q) || (/^\d+$/.test(q) && String(p.shirt_number ?? "") === q);
      };
      const visible = candidates.filter((p) => p.id === v || matches(p, transferSearch));
      const noMatch = Boolean(fold(transferSearch)) && !candidates.some((p) => matches(p, transferSearch));
      const who = staffAward ? "membro dello staff" : "giocatore";
      return <>
        <input type="search" value={transferSearch} autoComplete="off" disabled={!form.award_type}
          placeholder={form.award_type ? `Cerca ${who}: nome, cognome, numero o squadra` : "Scegli prima il riconoscimento"}
          aria-label={`Cerca ${who}`}
          onChange={(e) => { const value = e.target.value; setTransferSearch(value); if (!fold(value)) return; const first = candidates.find((p) => matches(p, value)); if (first) setField(f, first.id); }}
          onKeyDown={(e) => { if (e.key === "Escape") setTransferSearch(""); }} />
        {noMatch && <small className="admin-help-text">Nessun {who} trovato per “{transferSearch.trim()}”.</small>}
        <select value={String(v ?? "")} onChange={(e) => setField(f, e.target.value)} required disabled={!form.award_type}>
          <option value="">{form.award_type ? "Seleziona" : "Scegli prima il riconoscimento"}</option>
          {visible.map((p) => <option key={p.id} value={p.id}>{`${p.first_name} ${p.last_name} · #${p.shirt_number ?? "—"} · ${teamOf(p.team_id)}`}</option>)}
        </select>
        <small className="admin-help-text">{staffAward ? "Compaiono solo i membri con ruolo STAFF." : "Compaiono solo i giocatori (lo staff si assegna con “Staff del mese”)."} Scrivendo, viene selezionato il primo risultato.</small>
      </>;
    }
    if (f === "player_id" && resource === "transfer_market_entries") {
      // Search by name, surname, number or current team; the first match is picked while typing.
      const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
      const teamOf = (id: string) => lookups.teams.find((team) => team.id === id)?.name ?? "Senza squadra";
      const candidates = lookups.players
        .filter((p) => p.role?.trim().toUpperCase() !== "STAFF" && p.position?.trim().toUpperCase() !== "STAFF")
        .sort((a, b) => (a.last_name + " " + a.first_name).localeCompare(b.last_name + " " + b.first_name, "it"));
      const matches = (p: Player, query: string) => {
        const q = fold(query).replace(/^#/, "");
        if (!q) return true;
        const text = fold(p.first_name + " " + p.last_name + " " + p.last_name + " " + p.first_name + " " + teamOf(p.team_id));
        return text.includes(q) || (/^\d+$/.test(q) && String(p.shirt_number ?? "") === q);
      };
      const visible = candidates.filter((p) => p.id === v || matches(p, transferSearch));
      const label = (p: Player) => `${p.first_name} ${p.last_name} · #${p.shirt_number ?? "—"} · ${teamOf(p.team_id)}${p.team_id === form.team_id ? " (già in questa squadra)" : ""}`;
      const selected = candidates.find((p) => p.id === v);
      const noMatch = Boolean(fold(transferSearch)) && !candidates.some((p) => matches(p, transferSearch));
      return <>
        <input type="search" value={transferSearch} autoComplete="off" placeholder="Cerca giocatore da trasferire: nome, cognome, numero o squadra"
          aria-label="Cerca il giocatore da trasferire"
          onChange={(e) => { const value = e.target.value; setTransferSearch(value); if (!fold(value)) return; const first = candidates.find((p) => matches(p, value)); if (first) setField(f, first.id); }}
          onKeyDown={(e) => { if (e.key === "Escape") setTransferSearch(""); }} />
        {noMatch && <small className="admin-help-text">Nessun giocatore trovato: lascia “Non registrato” e compila i dati esterni.</small>}
        <select value={String(v ?? "")} onChange={(e) => setField(f, e.target.value)}>
          <option value="">Non registrato: compila i dati esterni sotto</option>
          {visible.map((p) => <option key={p.id} value={p.id}>{label(p)}</option>)}
        </select>
        {selected && form.team_id && selected.team_id !== form.team_id && <small className="admin-help-text"><strong>Trasferimento:</strong> salvando, {selected.first_name} {selected.last_name} passa da {teamOf(selected.team_id)} a {teamOf(String(form.team_id))}. Statistiche, presenze, eventi, MVP, voti e foto restano suoi; le partite già giocate restano alla squadra di allora.</small>}
        <small className="admin-help-text">Il giocatore entra nella lista giocatori della squadra dello slot: se scegli un giocatore di un’altra squadra viene trasferito qui. Per un nuovo giocatore lascia vuoto e inserisci nome e cognome nei campi successivi: verrà aggiunto alla squadra (se esiste già con lo stesso nome viene usato quello, senza doppioni).</small>
      </>;
    }    const rel = ["competition_id", "team_id", "home_team_id", "away_team_id", "match_id", "player_id", "related_player_id"]; if (rel.includes(f)) { const opts = relationOptions(f, resource, form, lookups); return <select value={String(v ?? "")} onChange={(e) => setField(f, e.target.value)} required={required[resource].includes(f)}><option value="">Seleziona</option>{opts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>; } if (f === "status") { const opts = resource === "competitions" ? options.competitionStatus : options.matchStatus; return <select value={String(v ?? "")} onChange={(e) => setField(f, e.target.value)} required><option value="">Seleziona</option>{opts.map((o) => <option key={o} value={o}>{o}</option>)}</select>; } if (options[f]) return <select value={String(v ?? "")} onChange={(e) => setField(f, e.target.value)} required={required[resource].includes(f)}><option value="">Seleziona</option>{options[f].map((o) => <option key={o} value={o}>{f === "event_type" && o === "presidential_penalty" ? "Rigore presidenziale" : f === "award_type" && o === "player" ? "POTM" : f === "award_type" && o === "staff" ? "Staff del mese" : o}</option>)}</select>; if (f === "slot_number") { const taken = occupiedSlots(rows, form.team_id, editing, lookups.players); const free = [1, 2, 3, 4, 5, 6].filter((slot) => !taken.has(slot)); return <><select value={String(v ?? "")} onChange={(e) => setField(f, e.target.value)} required disabled={!form.team_id || !free.length}>{!form.team_id && <option value="">Scegli prima la squadra</option>}{form.team_id && !free.length && <option value="">Nessuno slot libero</option>}{[1, 2, 3, 4, 5, 6].map((slot) => <option key={slot} value={String(slot)} disabled={taken.has(slot)}>{"Slot " + slot + (taken.has(slot) ? " · occupato da " + taken.get(slot) : "")}</option>)}</select><small className="admin-help-text">{!form.team_id ? "Gli slot liberi compaiono dopo aver scelto la squadra." : free.length ? "Slot liberi: " + free.join(", ") + ". Quelli occupati non sono selezionabili." : "Tutti i 6 slot di questa squadra sono occupati: modifica o elimina un acquisto esistente."}</small></>; } if (f === "statistics_group") return <><input type="text" value={String(v ?? "")} onChange={(e) => setField(f, e.target.value)} placeholder="es. Street Cup" /><small className="admin-help-text">Inserisci lo stesso nome in tutte le competizioni da riunire. Saranno mostrate sotto un’unica voce pubblica e aggregate nelle statistiche. Lascia vuoto per mantenerla separata.</small></> ; if (f === "description" || f === "article_body") return <RichTextEditor value={String(v ?? "")} onChange={(x) => setField(f, x)} />; if (f === "note") return <textarea rows={5} value={String(v ?? "")} onChange={(e) => setField(f, e.target.value)} />; const dt = f === "kickoff_at" || f === "published_at"; const date = f === "start_date" || f === "end_date"; const num = ["shirt_number", "home_score", "away_score", "minute", "sort_order", "external_shirt_number"].includes(f); const uploadable = isUploadableImage(f); const url = ["cta_url", "website_url", "content_url", "logo_url", "profile_image_url", "bg_less_image_url", "thumbnail_url", "flyer_url", "card_image_url", "activity_image_url", "external_photo_url", "video_url", "instagram_url"].includes(f); const input = <input type={dt ? "datetime-local" : date ? "date" : num ? "number" : url ? "url" : "text"} value={dt ? localDate(v) : v == null ? "" : String(v)} onChange={(e) => setField(f, e.target.value)} required={required[resource].includes(f)} min={f === "minute" ? 1 : num ? 0 : undefined} max={f === "minute" ? 50 : undefined} placeholder={f === "photo_drive_url" ? "Incolla il link alla galleria condivisa" : f === "video_url" ? "https://www.youtube.com/… (lascia vuoto per nascondere il pulsante)" : f === "instagram_url" ? "https://www.instagram.com/p/… (facoltativo)" : f === "month_label" ? "Settembre 2026" : undefined} />; if (!uploadable) return input; return <div className="admin-input-row">{input}<input className="file-input" type="file" accept="image/*" disabled={!canWrite || uploadingField === f} onChange={(e) => { const file = e.target.files?.[0]; if (file) void uploadFor(f, file); e.currentTarget.value = ""; }} />{uploadingField === f && <small className="admin-help-text">Caricamento…</small>}</div>; };
  return <div className="admin-resource"><div className="sl-admin__stats"><div className="sl-admin__stat"><span>Record totali</span><strong>{loading ? "—" : rows.length}</strong></div><div className="sl-admin__stat"><span>{narrowed ? "Risultati filtrati" : "Visualizzati"}</span><strong>{loading ? "—" : filteredRows.length}</strong></div><div className="sl-admin__stat"><span>Modulo</span><strong>{editing ? "Modifica" : "Nuovo"}</strong></div><div className="sl-admin__stat"><span>Permessi</span><strong data-tone={canWrite ? "ok" : "muted"}>{canWrite ? "Scrittura" : "Sola lettura"}</strong></div></div><section className="sl-admin__card"><div className="admin-resource__head"><div><span className="eyebrow">CRUD / {labels[resource]}</span><h2>{editing ? "Modifica record" : "Nuovo record"}</h2></div>{editing && <button className="btn btn--ghost" type="button" onClick={cancelEdit}>Annulla</button>}</div>{canWrite ? <form className="admin-form" onSubmit={save}><div className="admin-form__grid">{fields[resource].map((f) => f === "competition_ids" ? <fieldset className="admin-fieldset" key={f}><legend>{labelize(f)}</legend><p className="admin-fieldset__help">Seleziona tutte le competizioni a cui partecipa la squadra.</p><div className="admin-checkbox-group">{lookups.competitions.map((competition) => { const selected = Array.isArray(form.competition_ids) && form.competition_ids.map(String).includes(competition.id); return <label className="admin-checkbox" key={competition.id}><input type="checkbox" checked={selected} onChange={() => { const current = Array.isArray(form.competition_ids) ? form.competition_ids.map(String) : []; setField("competition_ids", selected ? current.filter((id) => id !== competition.id) : [...current, competition.id]); }} /><span>{competition.name}</span></label>; })}</div></fieldset> : <label key={f}>{labelize(f)}{render(f)}</label>)}</div>{message && <p className="admin-message">{message}</p>}<button className="btn btn--primary" type="submit">{editing ? "Salva modifiche" : "Crea record"}</button></form> : <div className="empty-state"><div className="empty-state__mark">R</div><div><h3>Accesso in sola lettura</h3><p>Questo ruolo non può modificare questa sezione.</p></div></div>}</section><section className="sl-admin__card sl-admin__card--table"><div className="admin-records">
  {usesMatchFilters && (
    <div className="match-report-admin__filters admin-match-filters" role="group" aria-label="Filtri partite">
      <label>Competizione
        <select value={matchFilters.competition} onChange={(e) => setMatchFilters((current) => ({ ...current, competition: e.target.value, matchday: "", team: "" }))}>
          <option value="">Tutte le competizioni</option>
          {competitionOptions.map((competition) => <option key={competition.id} value={competition.id}>{competition.name}</option>)}
        </select>
      </label>
      <label>Giornata
        <select value={matchFilters.matchday} onChange={(e) => setMatchFilter("matchday", e.target.value)}>
          <option value="">Tutte le giornate</option>
          {matchdayOptions.map((day) => <option key={day} value={day}>{matchdayLabel(day)}</option>)}
        </select>
      </label>
      <label>Stato
        <select value={matchFilters.status} onChange={(e) => setMatchFilter("status", e.target.value)}>
          <option value="">Tutti gli stati</option>
          {statusOptions.map((status) => <option key={status} value={status}>{matchStatusLabels[status] ?? status}</option>)}
        </select>
      </label>
      <label>Squadra
        <select value={matchFilters.team} onChange={(e) => setMatchFilter("team", e.target.value)}>
          <option value="">Tutte le squadre</option>
          {teamOptions.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
        </select>
      </label>
      <button className="btn btn--ghost btn--small admin-match-filters__reset" type="button" disabled={!matchFiltersActive} onClick={() => setMatchFilters(NO_MATCH_FILTERS)}>Azzera filtri</button>
    </div>
  )}
  <div className="admin-search">
    <div className="admin-search__field">
      <span className="admin-search__icon" aria-hidden="true">⌕</span>
      <input
        type="search"
        value={searchTerm}
        onChange={(e) => setSearchTerm(e.target.value)}
        placeholder={`Cerca in ${labels[resource].toLowerCase()}…`}
        aria-label={`Cerca in ${labels[resource].toLowerCase()}`}
      />
      {searchTerm && <button className="admin-search__clear" type="button" onClick={() => setSearchTerm("")} aria-label="Cancella ricerca">×</button>}
    </div>
    <span className="admin-search__count">{narrowed ? `${filteredRows.length} di ${rows.length}` : `${rows.length} record`}</span>
  </div>
  {lookupsError && <p className="admin-error" role="alert">{lookupsError} I nomi non disponibili verranno segnalati senza mostrare gli UUID.</p>}
  <div className="admin-table-wrap">
    {loading || lookupsLoading ? (
      <p className="admin-message">Caricamento record e nomi collegati…</p>
    ) : !rows.length ? (
      <p className="admin-message">Nessun record presente.</p>
    ) : !filteredRows.length ? (
      <p className="admin-message">{normalizedSearch ? `Nessun risultato per “${searchTerm}”${matchFiltersActive ? " con i filtri scelti" : ""}.` : "Nessun record per i filtri scelti."}</p>
    ) : (
      <table className="admin-table">
        <thead>
          <tr>
            {fields[resource].slice(0, 6).map((f) => <th key={f}>{labelize(f)}</th>)}
            <th>Azioni</th>
          </tr>
        </thead>
        <tbody>
          {filteredRows.map((r) => (
            <tr key={String(r[keys[resource]])}>
              {fields[resource].slice(0, 6).map((f) => (
                <td key={f}>{f === "status" && r[f] ? <span className="sl-admin__badge" data-status={String(r[f])}>{displayCellValue(resource, f, r, lookups)}</span> : displayCellValue(resource, f, r, lookups)}</td>
              ))}
              <td className="admin-actions">
                <button className="btn btn--ghost btn--small" type="button" onClick={() => edit(r)}>Modifica</button>{" "}
                <button className="btn btn--danger btn--small" type="button" onClick={() => void remove(r)}>Elimina</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    )}
  </div>
</div></section></div>;
}

function isUploadableImage(field: string) {
  // Photo Gallery stores an external share link, not an uploaded media asset.
  if (field === "photo_drive_url") return false;
  return field.includes("logo") || field.includes("image") || field.includes("photo") ||
    field.includes("thumbnail") || field === "flyer_url" || field === "card_image_url";
}

function Login({ onLogin }: { onLogin: (p: AdminProfile) => void }) { const [u, setU] = useState(""); const [c, setC] = useState(""); const [m, setM] = useState(""); const [busy, setBusy] = useState(false); const submit = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setM(""); try { const r = await signInWithAccessCode(u, c); if (r.error) throw r.error; const p = await getAuthenticatedAdmin(); if (!p) throw new Error("Profilo amministratore non valido."); onLogin(p); } catch (e) { setM(errorMessage(e, "Accesso non riuscito.")); } finally { setBusy(false); } }; return <div className="admin-login sl-admin-login"><img className="sl-admin-login__logo" src="/assets/pittogrammaBlack.webp" alt="Street League" /><span className="eyebrow">Area riservata</span><h1>Back office</h1><p>Accedi con username e codice permanente per gestire la piattaforma.</p>{m && <p className="admin-error">{m}</p>}<form onSubmit={submit}><label className="sl-admin-login__field"><span>Username</span><input value={u} onChange={(e) => setU(e.target.value)} placeholder="Username" autoComplete="username" /></label><label className="sl-admin-login__field"><span>Codice di accesso</span><input type="password" value={c} onChange={(e) => setC(e.target.value)} placeholder="Codice di accesso" autoComplete="current-password" /></label><button className="btn btn--primary" disabled={busy}>{busy ? "Accesso…" : "Accedi"}</button></form></div>; }



export default function AdminDashboard() {
  const [profile, setProfile] = useState<AdminProfile | null>(null); const [resource, setResource] = useState<AdminSection>("competitions"); const [booting, setBooting] = useState(true);
  useEffect(() => { void getAuthenticatedAdmin().then(setProfile).catch(() => setProfile(null)).finally(() => setBooting(false)); }, []);
  const logout = async () => { await supabase?.auth.signOut(); setProfile(null); setResource("competitions"); };
  if (!supabaseConfigured || booting) return <PageShell title="Admin" eyebrow="Street League"><div className="admin-help sl-admin-login"><h3>Configurazione</h3><p>Verifica le variabili Supabase prima di accedere al back office.</p></div></PageShell>;
  if (!profile) return <PageShell title="Admin" eyebrow="Street League"><Login onLogin={setProfile} /></PageShell>;
  const userName = profile.full_name ?? profile.username ?? profile.email ?? "Admin";
  const current = nav.find((item) => item.key === resource);
  const currentGroup = navGroups.find((group) => group.items.includes(resource));
  return <PageShell title="Back office" eyebrow={profile.role}>
    <div className="sl-admin">
      <aside className="sl-admin__sidebar">
        <div className="sl-admin__brand"><img src="/assets/pittogrammaBlack.webp" alt="Street League" /><span>Back office</span></div>
        <div className="sl-admin__user">
          <span className="sl-admin__avatar" aria-hidden="true">{userName.trim().charAt(0).toUpperCase()}</span>
          <div><strong>{userName}</strong><span>{roleLabels[profile.role] ?? profile.role}</span></div>
        </div>
        <nav className="sl-admin__nav" aria-label="Sezioni del back office">
          {navGroups.map((group) => (
            <div className="sl-admin__group" key={group.title}>
              <span className="sl-admin__group-title">{group.title}</span>
              {group.items.map((key) => {
                const item = nav.find((entry) => entry.key === key);
                if (!item) return null;
                return <button key={item.key} type="button" className={`sl-admin__nav-item${resource === item.key ? " is-active" : ""}`} aria-current={resource === item.key ? "page" : undefined} onClick={() => setResource(item.key)}><NavIcon section={item.key} /><span>{item.label}</span></button>;
              })}
            </div>
          ))}
        </nav>
        <button className="sl-admin__logout" type="button" onClick={() => void logout()}>
          <svg className="sl-admin__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" /></svg>
          <span>Esci</span>
        </button>
      </aside>
      <section className="sl-admin__main">
        <header className="sl-admin__topbar">
          <p className="sl-admin__crumb">Back office <span aria-hidden="true">/</span> {currentGroup?.title}</p>
          <h1>{current?.label}</h1>
          {sectionInfo[resource] && <p className="sl-admin__lead">{sectionInfo[resource]}</p>}
        </header>
        <div className="sl-admin__content">{resource === "penalties" ? <AdminPenalties canWrite={profile.role === "super_admin" || profile.role === "admin"} /> : resource === "monthly_rankings" ? <AdminMonthlyRankings /> : resource === "match_awards" ? <AdminMatchAwards /> : resource === "reports" ? <AdminMatchReports /> : resource === "media" ? <AdminMediaCleanup canDelete={profile.role === "super_admin" || profile.role === "admin"} /> : resource === "player_of_month" ? <><AdminTopSeven canWrite={profile.role === "super_admin" || profile.role === "admin"} /><Crud resource={resource} profile={profile} /></> : resource === "teams" && profile.role === "super_admin" ? <><Crud resource={resource} profile={profile} /><AdminPresidents /></> : <Crud resource={resource} profile={profile} />}</div>
      </section>
    </div>
  </PageShell>;
}
