import { supabase } from "./supabase";
import { getAllMatchLineups, getMatches, getPlayers } from "./api";
import type { GoalkeeperMatchRating, Match, MatchMvp } from "../types";

export type GoalkeeperMatchVote = {
  matchId: string;
  matchday: string | null;
  kickoffAt: string;
  opponentTeamId: string | null;
  rating: number;
  goalsConceded: number | null;
};

export type GoalkeeperVoteSummary = {
  total: number;
  count: number;
  average: number;
  /** Goals conceded only in finished matches for which this player has a rating. */
  goalsConceded: number;
  scoredMatches: number;
  goalsConcededPerMatch: number | null;
  votes: GoalkeeperMatchVote[];
};

export type CompetitionAwardScores = {
  goalkeepers: Record<string, GoalkeeperVoteSummary>;
  mvpCounts: Record<string, number>;
};

export function isGoalkeeperPosition(position: string | null | undefined): boolean {
  const value = (position ?? "").trim().toLocaleLowerCase("it");
  return value.includes("portier") || value.includes("goalkeeper") ||
    value.includes("goalie") || value === "gk" || value === "por";
}

export function isStaffPosition(position: string | null | undefined, role?: string | null): boolean {
  return position?.trim().toUpperCase() === "STAFF" ||
    role?.trim().toUpperCase() === "STAFF";
}

/**
 * Rank by the *sum* of the end-of-match votes: every rated match adds its points.
 * Equal totals are resolved by fewer goals conceded per rated match, then by fewer
 * matches needed to reach the total. Only rated matches with a recorded final score
 * count for goals conceded (unknown scores are not zeros).
 */
export function compareGoalkeeperScores(
  first: GoalkeeperVoteSummary | undefined,
  second: GoalkeeperVoteSummary | undefined,
): number {
  if (!first && !second) return 0;
  if (!first) return 1;
  if (!second) return -1;
  if (first.total !== second.total) return second.total - first.total;

  const a = first.goalsConcededPerMatch;
  const b = second.goalsConcededPerMatch;
  if (a === null || b === null) {
    if (a === null && b !== null) return 1;
    if (b === null && a !== null) return -1;
  } else if (a !== b) {
    return a - b;
  }

  // Same total and rate: fewer goals conceded, then fewer matches to reach the total.
  return first.goalsConceded - second.goalsConceded ||
    first.count - second.count;
}

/**
 * Tie-break shared by every individual ranking (marcatori, MVP, portieri, staff).
 * When the main value is equal, goals scored are a bonus and cards a penalty:
 * +1 per goal, -0.5 per yellow card (light), -2 per red card (heavier).
 */
export const TIEBREAK_WEIGHTS = { goal: 1, yellow: -0.5, red: -2 } as const;

export type TiebreakStats = { goals?: number; yellow_cards?: number; red_cards?: number };

export function tiebreakScore(stats: TiebreakStats | undefined): number {
  if (!stats) return 0;
  return (stats.goals ?? 0) * TIEBREAK_WEIGHTS.goal +
    (stats.yellow_cards ?? 0) * TIEBREAK_WEIGHTS.yellow +
    (stats.red_cards ?? 0) * TIEBREAK_WEIGHTS.red;
}

/** Higher bonus first (more goals, fewer cards). */
export function compareTiebreak(first: TiebreakStats | undefined, second: TiebreakStats | undefined): number {
  return tiebreakScore(second) - tiebreakScore(first);
}

export const TIEBREAK_NOTE = "A parità, conta il bonus/malus: +1 per ogni gol segnato, −0,5 per ogni ammonizione, −2 per ogni espulsione.";

/** "2 gol · 1 amm. · 0 esp." for the ranking rows. */
export function formatTiebreak(stats: TiebreakStats | undefined): string {
  return `${stats?.goals ?? 0} gol · ${stats?.yellow_cards ?? 0} amm. · ${stats?.red_cards ?? 0} esp.`;
}

/** Total keeper points ("14"), whole numbers without decimals. */
export function formatKeeperPoints(value: number): string {
  return value.toLocaleString("it-IT", { maximumFractionDigits: 1 });
}

/** Scores for one competition or a user-selected group of active competitions. */
export async function getCompetitionAwardScores(
  competitionIds: string[],
  matchFilter?: (match: Match) => boolean,
): Promise<CompetitionAwardScores> {
  const ids = [...new Set(competitionIds.filter(Boolean))];
  const empty: CompetitionAwardScores = { goalkeepers: {}, mvpCounts: {} };
  if (!supabase || !ids.length) return empty;

  const [matches, players, lineups, ratingsResponse, mvpResponse] = await Promise.all([
    getMatches(),
    getPlayers(),
    getAllMatchLineups(),
    supabase.from("goalkeeper_match_ratings").select("match_id,player_id,rating"),
    supabase.from("match_mvp").select("match_id,player_id"),
  ]);
  if (ratingsResponse.error) throw ratingsResponse.error;
  if (mvpResponse.error) throw mvpResponse.error;

  const finishedMatches = new Map(
    matches
      .filter((match) => ids.includes(match.competition_id) && match.status === "finished" &&
        (!matchFilter || matchFilter(match)))
      .map((match) => [match.id, match]),
  );
  const playerTeams = new Map(players.map((player) => [player.id, player.team_id]));
  // Prefer the historic lineup when a goalkeeper has subsequently changed teams.
  const lineupTeams = new Map(
    lineups.map((lineup) => [lineup.match_id + ":" + lineup.player_id, lineup.team_id]),
  );

  const sums = new Map<string, {
    total: number; count: number; goalsConceded: number;
    scoredMatches: number; votes: GoalkeeperMatchVote[];
  }>();
  ((ratingsResponse.data ?? []) as GoalkeeperMatchRating[]).forEach((entry) => {
    const match = finishedMatches.get(entry.match_id);
    if (!match) return;
    const teamId = lineupTeams.get(match.id + ":" + entry.player_id) ?? playerTeams.get(entry.player_id);
    const home = teamId === match.home_team_id;
    const away = teamId === match.away_team_id;
    const rawConceded = home ? match.away_score : away ? match.home_score : null;
    const goalsConceded = typeof rawConceded === "number" &&
      Number.isFinite(rawConceded) ? rawConceded : null;
    const current = sums.get(entry.player_id) ?? {
      total: 0, count: 0, goalsConceded: 0, scoredMatches: 0, votes: [],
    };
    sums.set(entry.player_id, {
      total: current.total + Number(entry.rating),
      count: current.count + 1,
      goalsConceded: current.goalsConceded + (goalsConceded ?? 0),
      scoredMatches: current.scoredMatches + (goalsConceded === null ? 0 : 1),
      votes: [...current.votes, {
        matchId: match.id,
        matchday: match.matchday,
        kickoffAt: match.kickoff_at,
        opponentTeamId: home ? match.away_team_id : away ? match.home_team_id : null,
        rating: Number(entry.rating),
        goalsConceded,
      }],
    });
  });

  const goalkeepers: Record<string, GoalkeeperVoteSummary> = {};
  sums.forEach((value, playerId) => {
    goalkeepers[playerId] = {
      ...value,
      average: value.total / value.count,
      goalsConcededPerMatch: value.scoredMatches
        ? value.goalsConceded / value.scoredMatches
        : null,
      votes: value.votes.sort((a, b) =>
        new Date(b.kickoffAt).getTime() - new Date(a.kickoffAt).getTime()),
    };
  });

  const mvpCounts: Record<string, number> = {};
  ((mvpResponse.data ?? []) as MatchMvp[]).forEach((entry) => {
    // Wildcard MVPs count for their match only, not in the season ranking.
    if (!finishedMatches.has(entry.match_id) || !entry.player_id) return;
    mvpCounts[entry.player_id] = (mvpCounts[entry.player_id] ?? 0) + 1;
  });

  return { goalkeepers, mvpCounts };
}
