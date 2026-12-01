import {
  getCompetitions, getMatches, getPlayerStatsForCompetitions, getStaffRankingForCompetitions,
  getStatisticsGroups, getTeams,
} from "./api";
import { formatKeeperPoints, formatTiebreak, getCompetitionAwardScores, TIEBREAK_NOTE } from "./awards";
import { rankPlayers, rankStaff, type PlayerRankingKey } from "./rankings";
import type { Match } from "../types";

/**
 * Internal monthly rankings (back office only, never shown on the public site): the same best
 * stats of the statistics page, computed only on the matches played in one calendar month
 * (Italian time), one block per competition / statistics group.
 */
export type MonthKey = { year: number; month: number }; // month: 1-12

const ROME = "Europe/Rome";
const monthParts = new Intl.DateTimeFormat("en-CA", { timeZone: ROME, year: "numeric", month: "2-digit" });

export function romeMonthOf(iso: string): MonthKey {
  const parts = monthParts.formatToParts(new Date(iso));
  return {
    year: Number(parts.find((part) => part.type === "year")?.value),
    month: Number(parts.find((part) => part.type === "month")?.value),
  };
}

export const currentRomeMonth = (): MonthKey => romeMonthOf(new Date().toISOString());

export const monthInputValue = ({ year, month }: MonthKey) => `${year}-${String(month).padStart(2, "0")}`;

export function parseMonthInput(value: string): MonthKey | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) return null;
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? { year: Number(match[1]), month } : null;
}

export function monthTitle({ year, month }: MonthKey) {
  const label = new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1, 15)));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

const inMonth = (key: MonthKey) => (match: Match) => {
  if (!match.kickoff_at) return false;
  const value = romeMonthOf(match.kickoff_at);
  return value.year === key.year && value.month === key.month;
};

const RANKINGS: Array<{ key: PlayerRankingKey | "staff"; title: string; unit: string }> = [
  { key: "goals", title: "Miglior marcatore", unit: "gol" },
  { key: "mvps", title: "Miglior giocatore", unit: "MVP partita" },
  { key: "goalkeepers", title: "Miglior portiere", unit: "punti voto" },
  { key: "staff", title: "Miglior membro staff", unit: "gol presidenziali" },
];

export type MonthlyRankingsReport = { text: string; fileName: string; groups: number; matches: number; finished: number };

const line = (char: string, length = 64) => char.repeat(length);
const pad = (value: number) => String(value).padStart(2, " ");
const dateLabel = (iso: string) => new Intl.DateTimeFormat("it-IT", {
  day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: ROME,
}).format(new Date(iso));

export async function buildMonthlyRankings(key: MonthKey): Promise<MonthlyRankingsReport> {
  const filter = inMonth(key);
  const [competitions, matches, teams] = await Promise.all([getCompetitions(), getMatches(), getTeams()]);
  const monthMatches = matches.filter(filter);
  const teamName = new Map(teams.map((team) => [team.id, team.name]));
  // Every competition with matches in the month, grouped like the statistics page.
  const groups = (await getStatisticsGroups(competitions))
    .filter((group) => monthMatches.some((match) => group.competition_ids.includes(match.competition_id)));

  const out: string[] = [];
  const title = monthTitle(key);
  out.push(line("="), "STREET LEAGUE BARI · CLASSIFICHE MENSILI (USO INTERNO)", line("="));
  out.push(`Mese: ${title} · solo le partite con calcio d'inizio in questo mese (ora italiana)`);
  out.push(`Generato il: ${dateLabel(new Date().toISOString())}`);
  out.push(`Partite del mese: ${monthMatches.length} (concluse: ${monthMatches.filter((m) => m.status === "finished").length})`);
  out.push("Dati mensili, non cumulativi: non includono i mesi precedenti del torneo.");
  out.push(`Parità: ${TIEBREAK_NOTE}`);
  if (!groups.length) out.push("", "Nessuna partita registrata in questo mese.");

  for (const group of groups) {
    const [players, staff, awards] = await Promise.all([
      getPlayerStatsForCompetitions(group.competition_ids, filter),
      getStaffRankingForCompetitions(group.competition_ids, undefined, filter),
      getCompetitionAwardScores(group.competition_ids, filter),
    ]);
    const groupMatches = monthMatches.filter((match) => group.competition_ids.includes(match.competition_id));
    const matchdays = [...new Set(groupMatches.map((match) => match.matchday?.trim()).filter(Boolean))];
    out.push("", "", line("="), group.name.toUpperCase(), line("="));
    out.push(`Partite nel mese: ${groupMatches.length} (concluse: ${groupMatches.filter((m) => m.status === "finished").length})` +
      (matchdays.length ? ` · giornate: ${matchdays.join(", ")}` : ""));

    for (const ranking of RANKINGS) {
      out.push("", `${ranking.title.toUpperCase()} (${ranking.unit})`, line("-"));
      if (ranking.key === "staff") {
        const rows = rankStaff(staff).filter((entry) => entry.presidential_penalties > 0);
        if (!rows.length) { out.push("Nessun dato nel mese."); continue; }
        rows.forEach((entry, index) => {
          const team = teamName.get(entry.player.team_id) ?? "—";
          out.push(`${pad(index + 1)}. ${entry.player.first_name} ${entry.player.last_name} · ${team} · ` +
            `${entry.presidential_penalties} gol` +
            ` · amm. ${entry.yellow_cards} · esp. ${entry.red_cards}`);
        });
        continue;
      }
      const rows = rankPlayers(ranking.key, players, awards);
      if (!rows.length) { out.push("Nessun dato nel mese."); continue; }
      rows.forEach((player, index) => {
        const team = teamName.get(player.team_id) ?? "—";
        let value: string;
        if (ranking.key === "goals") value = `${player.stats.goals} gol`;
        else if (ranking.key === "mvps") value = `${awards.mvpCounts[player.id] ?? 0} MVP`;
        else {
          const keeper = awards.goalkeepers[player.id];
          const perMatch = keeper?.goalsConcededPerMatch;
          value = `${formatKeeperPoints(keeper?.total ?? 0)} punti · ${keeper?.count ?? 0} ${keeper?.count === 1 ? "voto" : "voti"}` +
            ` · GS/gara ${perMatch == null ? "n/d" : perMatch.toLocaleString("it-IT", { maximumFractionDigits: 2 })}`;
        }
        out.push(`${pad(index + 1)}. ${player.first_name} ${player.last_name} · ${team} · ${value} · spareggio: ${formatTiebreak(player.stats)}`);
      });
    }
  }
  out.push("", line("="), "Fine del file.", "");

  return {
    text: out.join("\r\n"),
    fileName: `street-league-classifiche-${monthInputValue(key)}.txt`,
    groups: groups.length,
    matches: monthMatches.length,
    finished: monthMatches.filter((m) => m.status === "finished").length,
  };
}
