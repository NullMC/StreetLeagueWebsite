import { supabase } from "./supabase";
import type {
  Competition,
  Match,
  Team,
  Player,
  Partner,
  ActiveCollaboration,
  SocialContent,
  GoalkeeperMatchRating,
  MatchEvent,
  MatchLineup,
  MatchMvp,
  MatchWildcard,
  MonthlyTopSeven,
  PlayerStats,
  StaffRankingEntry,
  StatisticsGroup,
  TeamPenalty,
} from "../types";

async function getRows<T>(query: any): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as T[];
}

export async function getCompetitions(): Promise<Competition[]> {
  if (!supabase) return [];
  return getRows<Competition>(
    supabase
      .from("competitions")
      .select("*")
      .order("start_date", { ascending: false }),
  );
}

export async function getActiveCompetitions(): Promise<Competition[]> {
  if (!supabase) return [];
  return getRows<Competition>(
    supabase
      .from("competitions")
      .select("*")
      .eq("status", "active")
      .order("start_date", { ascending: true, nullsFirst: false })
      .order("name"),
  );
}

export async function getStatisticsGroups(
  competitions?: Competition[],
): Promise<StatisticsGroup[]> {
  const active = competitions ?? (await getActiveCompetitions());
  const grouped = new Map<string, Competition[]>();

  active.forEach((competition) => {
    const key = competition.statistics_group?.trim() || competition.id;
    const current = grouped.get(key) ?? [];
    current.push(competition);
    grouped.set(key, current);
  });

  return Array.from(grouped.entries()).map(([id, members]) => ({
    id,
    name: members[0].statistics_group?.trim() || members[0].name,
    competition_ids: members.map((competition) => competition.id),
    competitions: members,
  }));
}

export async function getActiveCompetition(): Promise<Competition | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("competitions")
    .select("*")
    .eq("status", "active")
    .order("start_date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data as Competition | null;
}

export async function getCurrentCompetition(): Promise<Competition | null> {
  const active = await getActiveCompetition();
  if (active) return active;
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("competitions")
    .select("*")
    .eq("status", "upcoming")
    .order("start_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  if (data) return data as Competition;

  const { data: latest, error: latestError } = await supabase
    .from("competitions")
    .select("*")
    .eq("status", "finished")
    .order("end_date", { ascending: false, nullsFirst: false })
    .order("start_date", { ascending: false, nullsFirst: false })
    .limit(1)
    .maybeSingle();

  if (latestError) throw latestError;
  return (latest as Competition | null) ?? null;
}

export async function getTeams(competitionId?: string): Promise<Team[]> {
  if (!supabase) return [];

  const query = competitionId
    ? supabase
        .from("teams")
        .select("*, competition_teams!inner(competition_id)")
        .eq("competition_teams.competition_id", competitionId)
        .order("name")
    : supabase
        .from("teams")
        .select("*, competition_teams(competition_id)")
        .order("name");

  const { data, error } = await query;
  if (error) throw error;

  return ((data ?? []) as Array<Team & {
    competition_teams?: Array<{ competition_id: string }>;
  }>).map((row) => {
    const memberships = Array.isArray(row.competition_teams)
      ? row.competition_teams.map((item) => item.competition_id)
      : [];
    const { competition_teams: _memberships, ...team } = row;
    return {
      ...team,
      competition_ids: memberships,
    };
  });
}


export async function getPlayers(teamId?: string): Promise<Player[]> {
  if (!supabase) return [];
  let query = supabase
    .from("players")
    .select("*")
    .order("last_name")
    .order("first_name");
  if (teamId) query = query.eq("team_id", teamId);
  return getRows<Player>(query);
}

export async function getMatches(competitionId?: string): Promise<Match[]> {
  if (!supabase) return [];
  let query = supabase
    .from("matches")
    .select("*")
    .order("kickoff_at", { ascending: true });
  if (competitionId) query = query.eq("competition_id", competitionId);
  return getRows<Match>(query);
}

/** Tutte le partite di una squadra (casa o trasferta), filtrate lato database: nessun limite di righe sul calendario completo. */
export async function getTeamMatches(teamId: string): Promise<Match[]> {
  if (!supabase) return [];
  return getRows<Match>(
    supabase
      .from("matches")
      .select("*")
      .or(`home_team_id.eq.${teamId},away_team_id.eq.${teamId}`)
      .order("kickoff_at", { ascending: true }),
  );
}

export async function getPartners(): Promise<Partner[]> {
  if (!supabase) return [];
  return getRows<Partner>(
    supabase
      .from("partners")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("name"),
  );
}

export async function getActiveCollaborations(): Promise<
  ActiveCollaboration[]
> {
  if (!supabase) return [];
  return getRows<ActiveCollaboration>(
    supabase
      .from("active_collaborations")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false }),
  );
}

export async function getSocialContentById(id: string): Promise<SocialContent | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from("social_contents").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data as SocialContent | null;
}

export async function getMatchLineups(matchId: string): Promise<MatchLineup[]> {
  if (!supabase) return [];
  return getRows<MatchLineup>(supabase.from("match_lineups").select("*")
    .eq("match_id", matchId).order("starter", { ascending: false }));
}

export async function getSocialContent(): Promise<SocialContent[]> {
  if (!supabase) return [];
  const ordered = await supabase.from("social_contents").select("*")
    .order("sort_order", { ascending: true })
    .order("published_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(18);
  if (ordered.error) {
    // Keep the public carousel operational until migration 23 is applied.
    if (ordered.error.code === "42703" || /sort_order.*(?:does not exist|not found)/i.test(ordered.error.message)) {
      return getRows<SocialContent>(
        supabase.from("social_contents").select("*")
          .order("published_at", { ascending: false, nullsFirst: false })
          .limit(18),
      );
    }
    throw ordered.error;
  }
  return (ordered.data ?? []) as SocialContent[];
}

export async function getMatch(id: string): Promise<Match | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("matches")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data as Match | null;
}

export async function getMatchEvents(matchId: string): Promise<MatchEvent[]> {
  if (!supabase) return [];
  return getRows<MatchEvent>(
    supabase
      .from("match_events")
      .select("*")
      .eq("match_id", matchId)
      .order("minute", { ascending: true }),
  );
}

export async function getMatchMvp(matchId: string): Promise<MatchMvp | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("match_mvp")
    .select("*")
    .eq("match_id", matchId)
    .maybeSingle();
  if (error) throw error;
  return data as MatchMvp | null;
}

/** Wildcards of one match, or of every match when no id is given. */
export async function getMatchWildcards(matchId?: string): Promise<MatchWildcard[]> {
  if (!supabase) return [];
  let query = supabase.from("match_wildcards").select("*");
  if (matchId) query = query.eq("match_id", matchId);
  const { data, error } = await query;
  // Before migration 24 the table does not exist: behave as if there were no Wildcards.
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205" || /match_wildcards/.test(error.message)) return [];
    throw error;
  }
  return (data ?? []) as MatchWildcard[];
}

export async function getAllMatchLineups(): Promise<MatchLineup[]> {
  if (!supabase) return [];
  return getRows<MatchLineup>(supabase.from("match_lineups").select("*"));
}

export async function getAllMatchMvps(): Promise<MatchMvp[]> {
  if (!supabase) return [];
  return getRows<MatchMvp>(supabase.from("match_mvp").select("*"));
}

export async function getAllGoalkeeperRatings(): Promise<GoalkeeperMatchRating[]> {
  if (!supabase) return [];
  return getRows<GoalkeeperMatchRating>(supabase.from("goalkeeper_match_ratings").select("match_id,player_id,rating"));
}

/** Latest Top 7 compiled from the back office, or null if none (or the table is missing). */
export async function getLatestTopSeven(): Promise<MonthlyTopSeven | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("monthly_top_seven")
    .select("*")
    .order("compiled_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    if (error.code === "42P01" || error.code === "PGRST205" || /monthly_top_seven/.test(error.message)) return null;
    throw error;
  }
  return (data as MonthlyTopSeven | null) ?? null;
}

export async function getAllMatchEvents(): Promise<MatchEvent[]> {
  if (!supabase) return [];
  return getRows<MatchEvent>(supabase.from("match_events").select("*"));
}

/** Optional match filter (e.g. the matches of one month): without it every match counts. */
export type MatchFilter = (match: Match) => boolean;

export async function getStaffRankingForCompetitions(
  competitionIds: string[],
  month?: { year: number; month: number },
  matchFilter?: MatchFilter,
): Promise<StaffRankingEntry[]> {
  const ids = [...new Set(competitionIds.filter(Boolean))];
  if (!ids.length || !supabase) return [];

  const [players, matches, events, memberships] = await Promise.all([
    getPlayers(),
    getMatches(),
    getAllMatchEvents(),
    getRows<{ team_id: string }>(
      supabase.from("competition_teams").select("team_id").in("competition_id", ids),
    ),
  ]);

  const competitionTeamIds = new Set(
    memberships.map((membership) => membership.team_id),
  );
  const scopedMatches = matches.filter((match) =>
    ids.includes(match.competition_id) && (!matchFilter || matchFilter(match)),
  );
  // Staff of the competition's teams, plus staff with events in its matches who later changed team.
  const scopedMatchIds = new Set(scopedMatches.map((match) => match.id));
  const actedHere = new Set(events
    .filter((event) => event.player_id && scopedMatchIds.has(event.match_id))
    .map((event) => event.player_id as string));
  const staffPlayers = players.filter(
    (player) =>
      (competitionTeamIds.has(player.team_id) || actedHere.has(player.id)) &&
      (player.role?.trim().toUpperCase() === "STAFF" ||
        player.position?.trim().toUpperCase() === "STAFF"),
  );
  const staffIds = new Set(staffPlayers.map((player) => player.id));
  const competitionMatches = new Map(
    scopedMatches.map((match) => [match.id, match]),
  );
  const counts = new Map(staffPlayers.map((player) => [player.id, 0]));
  const yellows = new Map<string, number>();
  const reds = new Map<string, number>();

  events.forEach((event) => {
    const isCard = event.event_type === "yellow_card" || event.event_type === "red_card";
    if ((event.event_type !== "presidential_penalty" && !isCard) || !event.player_id) return;
    if (!staffIds.has(event.player_id)) return;
    const match = competitionMatches.get(event.match_id);
    if (!match) return;

    if (month) {
      const date = new Date(match.kickoff_at);
      if (
        date.getFullYear() !== month.year ||
        date.getMonth() + 1 !== month.month
      ) return;
    }

    if (event.event_type === "yellow_card") yellows.set(event.player_id, (yellows.get(event.player_id) ?? 0) + 1);
    else if (event.event_type === "red_card") reds.set(event.player_id, (reds.get(event.player_id) ?? 0) + 1);
    else counts.set(event.player_id, (counts.get(event.player_id) ?? 0) + 1);
  });

  return staffPlayers
    .map((player) => ({
      player,
      presidential_penalties: counts.get(player.id) ?? 0,
      yellow_cards: yellows.get(player.id) ?? 0,
      red_cards: reds.get(player.id) ?? 0,
    }))
    .sort(
      (a, b) =>
        b.presidential_penalties - a.presidential_penalties ||
        // Tie: goals are already equal, so fewer cards wins (-0.5 yellow, -2 red).
        (b.yellow_cards * -0.5 + b.red_cards * -2) - (a.yellow_cards * -0.5 + a.red_cards * -2) ||
        a.player.last_name.localeCompare(b.player.last_name, "it") ||
        a.player.first_name.localeCompare(b.player.first_name, "it"),
    );
}

export async function getStaffRanking(
  competitionId: string,
  month?: { year: number; month: number },
): Promise<StaffRankingEntry[]> {
  return getStaffRankingForCompetitions([competitionId], month);
}

export async function getPlayerStats(playerId: string): Promise<PlayerStats> {
  const [matches, events, lineups, mvps] = await Promise.all([
    getMatches(),
    getAllMatchEvents(),
    getAllMatchLineups(),
    getAllMatchMvps(),
  ]);

  const playerLineups = lineups.filter((x) => x.player_id === playerId);
  const playerEvents = events.filter(
    (x) => x.player_id === playerId || x.related_player_id === playerId,
  );
  const playerMvpCount = mvps.filter((x) => x.player_id === playerId).length;

  const goals = playerEvents.filter(
    (x) =>
      x.player_id === playerId &&
      (x.event_type === "goal" || x.event_type === "presidential_penalty"),
  ).length;
  const assists = playerEvents.filter(
    (x) => x.player_id === playerId && x.event_type === "assist",
  ).length;
  const yellowCards = playerEvents.filter(
    (x) => x.player_id === playerId && x.event_type === "yellow_card",
  ).length;
  const redCards = playerEvents.filter(
    (x) => x.player_id === playerId && x.event_type === "red_card",
  ).length;
  const fouls = playerEvents.filter(
    (x) => x.player_id === playerId && x.event_type === "foul",
  ).length;

  const finishedMatches = new Map(
    matches.filter((m) => m.status === "finished").map((m) => [m.id, m]),
  );

  let cleanSheets = 0;
  for (const lineup of playerLineups) {
    const match = finishedMatches.get(lineup.match_id);
    if (!match) continue;
    const isHome = match.home_team_id === lineup.team_id;
    const isAway = match.away_team_id === lineup.team_id;
    if (isHome && match.away_score === 0) cleanSheets++;
    if (isAway && match.home_score === 0) cleanSheets++;
  }

  return {
    goals,
    appearances: playerLineups.length,
    assists,
    yellow_cards: yellowCards,
    red_cards: redCards,
    fouls,
    clean_sheets: cleanSheets,
    mvps: playerMvpCount,
  };
}

export async function getPlayerStatsForCompetitions(
  competitionIds?: string[],
  matchFilter?: MatchFilter,
): Promise<Array<Player & { stats: PlayerStats }>> {
  const ids = competitionIds?.filter(Boolean);
  const [players, matches, events, lineups, mvps] = await Promise.all([
    getPlayers(),
    getMatches(),
    getAllMatchEvents(),
    getAllMatchLineups(),
    getAllMatchMvps(),
  ]);

  const scopedMatches = (ids?.length
    ? matches.filter((match) => ids.includes(match.competition_id))
    : matches).filter((match) => !matchFilter || matchFilter(match));
  const matchIds = new Set(scopedMatches.map((match) => match.id));
  const scopedLineups = lineups.filter((lineup) => matchIds.has(lineup.match_id));
  const scopedEvents = events.filter((event) => matchIds.has(event.match_id));
  const scopedMvps = mvps.filter((mvp) => matchIds.has(mvp.match_id));
  let teamIds: Set<string> | null = null;
  if (ids?.length && supabase) {
    const { data: memberships, error: membershipError } = await supabase
      .from("competition_teams")
      .select("team_id")
      .in("competition_id", ids);
    if (membershipError) throw membershipError;
    teamIds = new Set(
      ((memberships ?? []) as Array<{ team_id: string }>).map(
        (membership) => membership.team_id,
      ),
    );
  }

  // Players of the competition's teams, plus anyone who played in its matches and was later
  // transferred elsewhere: their past stats stay in the rankings of that competition.
  const playedHere = new Set<string>([
    ...scopedLineups.map((lineup) => lineup.player_id),
    ...scopedEvents.map((event) => event.player_id).filter((id): id is string => Boolean(id)),
  ]);
  const scopedPlayers = teamIds
    ? players.filter((player) => teamIds.has(player.team_id) || playedHere.has(player.id))
    : players;

  const finishedMatches = new Map(
    scopedMatches.filter((m) => m.status === "finished").map((m) => [m.id, m]),
  );

  return scopedPlayers.map((player) => {
    const playerLineups = scopedLineups.filter((x) => x.player_id === player.id);
    const playerEvents = scopedEvents.filter(
      (x) => x.player_id === player.id || x.related_player_id === player.id,
    );
    let cleanSheets = 0;
    for (const lineup of playerLineups) {
      const match = finishedMatches.get(lineup.match_id);
      if (!match) continue;
      if (match.home_team_id === lineup.team_id && match.away_score === 0) cleanSheets++;
      if (match.away_team_id === lineup.team_id && match.home_score === 0) cleanSheets++;
    }
    const stats: PlayerStats = {
      goals: playerEvents.filter((x) => x.player_id === player.id && (x.event_type === "goal" || x.event_type === "presidential_penalty")).length,
      appearances: playerLineups.length,
      assists: playerEvents.filter((x) => x.player_id === player.id && x.event_type === "assist").length,
      yellow_cards: playerEvents.filter((x) => x.player_id === player.id && x.event_type === "yellow_card").length,
      red_cards: playerEvents.filter((x) => x.player_id === player.id && x.event_type === "red_card").length,
      fouls: playerEvents.filter((x) => x.player_id === player.id && x.event_type === "foul").length,
      clean_sheets: cleanSheets,
      mvps: scopedMvps.filter((x) => x.player_id === player.id).length,
    };
    return { ...player, stats };
  });
}

export async function getAllPlayerStats(): Promise<Array<Player & { stats: PlayerStats }>> {
  return getPlayerStatsForCompetitions();
}

/**
 * Penalty points of a competition (or of every competition). Before migration 36 the table
 * does not exist yet: the standings then simply show no penalty instead of failing.
 */
export async function getTeamPenalties(competitionId?: string): Promise<TeamPenalty[]> {
  if (!supabase) return [];
  let query = supabase.from("team_penalties").select("*").order("created_at", { ascending: true });
  if (competitionId) query = query.eq("competition_id", competitionId);
  const { data, error } = await query;
  if (error) {
    if (/team_penalties|schema cache|does not exist/i.test(error.message)) return [];
    throw error;
  }
  return (data ?? []) as TeamPenalty[];
}

export function calculateStandings(teams: Team[], matches: Match[], penalties: TeamPenalty[] = []) {
  const table = teams.map((team) => ({
    team,
    /** Sum of the penalty points already subtracted from `points`. */
    penalty: 0,
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    gf: 0,
    ga: 0,
    gd: 0,
    points: 0,
  }));
  const map = new Map(table.map((entry) => [entry.team.id, entry]));

  matches
    .filter(
      (match) =>
        match.status === "finished" &&
        match.home_score !== null &&
        match.home_score !== undefined &&
        match.away_score !== null &&
        match.away_score !== undefined &&
        Number.isFinite(Number(match.home_score)) &&
        Number.isFinite(Number(match.away_score)) &&
        Number(match.home_score) >= 0 &&
        Number(match.away_score) >= 0,
    )
    .forEach((match) => {
      const home = map.get(match.home_team_id);
      const away = map.get(match.away_team_id);
      if (!home || !away) return;
      const hg = Number(match.home_score);
      const ag = Number(match.away_score);
      home.played++;
      away.played++;
      home.gf += hg;
      home.ga += ag;
      away.gf += ag;
      away.ga += hg;
      if (hg > ag) {
        home.wins++;
        home.points += 3;
        away.losses++;
      } else if (hg < ag) {
        away.wins++;
        away.points += 3;
        home.losses++;
      } else {
        home.draws++;
        away.draws++;
        home.points++;
        away.points++;
      }
    });

  penalties.forEach((penalty) => {
    const entry = map.get(penalty.team_id);
    const points = Number(penalty.points);
    if (!entry || !Number.isFinite(points) || points <= 0) return;
    entry.penalty += points;
    entry.points -= points;
  });

  return table
    .map((entry) => ({ ...entry, gd: entry.gf - entry.ga }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.gd - a.gd ||
        b.gf - a.gf ||
        a.team.name.localeCompare(b.team.name, "it"),
    );
}

export function subscribeToCompetition(onChange: () => void) {
  if (!supabase) return () => {};
  const client = supabase;
  const existingChannel = client
    .getChannels()
    .find((channel) => channel.topic === "realtime:street-league-live");
  if (existingChannel) void client.removeChannel(existingChannel);

  const channel = client
    .channel("street-league-live")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "competitions" },
      onChange,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "competition_teams" },
      onChange,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "team_penalties" },
      onChange,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "players" },
      onChange,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "matches" },
      onChange,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "match_events" },
      onChange,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "match_lineups" },
      onChange,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "match_mvp" },
      onChange,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "partners" },
      onChange,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "social_contents" },
      onChange,
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "active_collaborations" },
      onChange,
    )
    .subscribe();

  return () => void client.removeChannel(channel);
}
