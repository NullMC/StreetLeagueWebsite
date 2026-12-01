import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import { SectionTitle } from "../components/SectionTitle";
import { EmptyState } from "../components/EmptyState";
import { PersonName } from "../components/PersonName";
import { SponsorWatermarkStrip } from "../components/SponsorWatermarkStrip";
import {
  getActiveCompetitions,
  getPlayerStatsForCompetitions,
  getStaffRankingForCompetitions,
  getStatisticsGroups,
  getTeams,
} from "../lib/api";
import type { Player, PlayerStats, StaffRankingEntry, StatisticsGroup, Team } from "../types";
import { TIEBREAK_NOTE, formatKeeperPoints, formatTiebreak, getCompetitionAwardScores, type CompetitionAwardScores } from "../lib/awards";
import { playerRankingScore, rankPlayers, rankStaff } from "../lib/rankings";

type DetailKey = "goals" | "mvps" | "goalkeepers" | "clean_sheets" | "staff";
type RankedPlayer = Player & { stats: PlayerStats; team_name: string };
type DetailData = {
  group: StatisticsGroup;
  players: RankedPlayer[];
  staff: StaffRankingEntry[];
  awards: CompetitionAwardScores;
  teamNames: Record<string, string>;
};

const config: Record<DetailKey, { title: string; unit: string }> = {
  goals: { title: "Miglior marcatore", unit: "gol" },
  mvps: { title: "Classifica MVP", unit: "MVP partita" },
  goalkeepers: { title: "Miglior portiere", unit: "punti voto totali" },
  clean_sheets: { title: "Miglior portiere", unit: "punti voto totali" },
  staff: { title: "Classifica staff", unit: "gol" },
};

export default function StatsDetail() {
  const { groupId = "", statKey = "" } = useParams();
  const key = statKey as DetailKey;
  const validKey = key === "goals" || key === "mvps" || key === "goalkeepers" || key === "clean_sheets" || key === "staff";
  const [data, setData] = useState<DetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;
    async function load() {
      setLoading(true);
      setData(null);
      if (!validKey) {
        setError("La classifica richiesta non è disponibile.");
        setLoading(false);
        return;
      }
      try {
        const activeCompetitions = await getActiveCompetitions();
        const groups = await getStatisticsGroups(activeCompetitions);
        const group = groups.find((item) => item.id === groupId);
        if (!group) {
          if (mounted) setError("La competizione selezionata non è attiva o non esiste.");
          return;
        }
        const [playerRows, staff, awards, allTeams] = await Promise.all([
          getPlayerStatsForCompetitions(group.competition_ids),
          getStaffRankingForCompetitions(group.competition_ids),
          getCompetitionAwardScores(group.competition_ids),
          getTeams(),
        ]);
        const teamById = new Map<string, Team>(allTeams.map((team) => [team.id, team]));
        const players: RankedPlayer[] = playerRows
          .map((player) => ({ ...player, team_name: teamById.get(player.team_id)?.name ?? "—" }));
        if (mounted) {
          setData({
            group,
            players: players,
            staff: staff,
            awards,
            teamNames: Object.fromEntries(allTeams.map((team) => [team.id, team.name])),
          });
          setError("");
        }
      } catch (loadError) {
        if (mounted) setError(loadError instanceof Error ? loadError.message : "Impossibile caricare la classifica.");
      } finally {
        if (mounted) setLoading(false);
      }
    }
    void load();
    return () => { mounted = false; };
  }, [groupId, validKey]);

  const players = data?.players ?? [];
  const awards = data?.awards;
  const isKeeperRanking = key === "goalkeepers" || key === "clean_sheets";
  const score = (player: RankedPlayer): number =>
    key === "staff" ? 0 : playerRankingScore(key, player, awards);
  const playerRanking = validKey && key !== "staff" ? rankPlayers(key, players, awards) : [];
  const displayScore = (player: RankedPlayer): string =>
    isKeeperRanking
      ? formatKeeperPoints(score(player))
      : String(score(player));
  const staffRanking = rankStaff(data?.staff ?? []);

  return (
    <PageShell>
      <div className="page platform-stats-detail">
        <header className="platform-page-heading">
          <SectionTitle as="h1" eyebrow={data?.group.name ?? "Statistiche"} title={validKey ? config[key].title : "Classifica"} />
          <p>
            {key === "mvps"
              ? "Numero di riconoscimenti MVP ottenuti nelle singole partite delle competizioni attive selezionate. " + TIEBREAK_NOTE
              : isKeeperRanking
                ? "Somma dei voti da 1 a 5 ricevuti a fine partita: ogni gara valutata aggiunge i suoi punti al totale. " + TIEBREAK_NOTE + " Se resta la parità, prevale chi ha subito meno gol per partita, poi chi ha giocato meno gare."
                : key === "staff"
                  ? "Gol presidenziali segnati dai membri dello staff. A parità, conta il malus dei cartellini: −0,5 per ogni ammonizione, −2 per ogni espulsione."
                  : "Classifica completa della statistica, calcolata sui dati registrati per le competizioni attive selezionate. " + TIEBREAK_NOTE}
          </p>
          <a className="stats-detail-back" href="/statistiche">← Torna alle statistiche</a>
        </header>

        {data?.group.competitions.length ? (
          <div className="stats-detail-scope">
            <span>Competizione</span>
            <strong>{data.group.name}</strong>
            {data.group.competitions.length > 1 ? (
              <small>Dati aggregati: {data.group.competitions.map((competition) => competition.name).join(", ")}</small>
            ) : null}
          </div>
        ) : null}

        {error ? <p className="admin-error">{error}</p> : null}
        {loading ? (
          <p className="admin-message">Caricamento classifica…</p>
        ) : !data ? (
          <EmptyState title="Classifica non disponibile" text={error || "Non è stato possibile trovare la competizione."} />
        ) : key === "staff" ? (
          staffRanking.length ? (
            <div className="leaderboard stats-detail-leaderboard stats-detail-leaderboard--staff" role="table" aria-label={config.staff.title}>
              <div className="table-row head">
                <span>#</span><span>Membro staff</span><span>Gol</span>
              </div>
              {staffRanking.map((entry, index) => {
                const player = entry.player;
                const photo = player.profile_image_url || player.bg_less_image_url;
                return (
                  <a className="table-row" href={"/giocatori/" + player.id} key={player.id}>
                    <span className="position">{String(index + 1).padStart(2, "0")}</span>
                    <span className="stats-detail-player">
                      {photo ? <img loading="lazy" decoding="async" src={photo} alt="" /> : <span className="stats-detail-player__placeholder">{player.first_name.slice(0, 1)}{player.last_name.slice(0, 1)}</span>}
                      <span><strong><PersonName first={player.first_name} last={player.last_name} /></strong><small>{player.position || "Staff"} · {entry.yellow_cards ?? 0} amm. · {entry.red_cards ?? 0} esp.</small></span>
                    </span>
                    <strong>{entry.presidential_penalties}</strong>
                  </a>
                );
              })}
            </div>
          ) : (
            <EmptyState title="Nessun membro staff" text="La classifica si popolerà quando saranno registrati i membri staff." />
          )
        ) : playerRanking.length ? (
          <div className="leaderboard stats-detail-leaderboard" role="table" aria-label={config[key].title}>
            <div className="table-row head">
              <span>#</span><span>Giocatore</span><span>Squadra</span><span>{config[key].unit}</span>
            </div>
            {playerRanking.map((player, index) => {
              const photo = player.profile_image_url || player.bg_less_image_url;
              return (
                <div className="stats-detail-ranking-entry" key={player.id}>
                  <a className="table-row" href={"/giocatori/" + player.id}>
                    <span className="position">{String(index + 1).padStart(2, "0")}</span>
                    <span className="stats-detail-player">
                    {photo ? <img loading="lazy" decoding="async" src={photo} alt="" /> : <span className="stats-detail-player__placeholder">{player.first_name.slice(0, 1)}{player.last_name.slice(0, 1)}</span>}
                    <span><strong><PersonName first={player.first_name} last={player.last_name} /></strong><small>{player.position || "Giocatore"} · {formatTiebreak(player.stats)}</small></span>
                  </span>
                  <span className="stats-detail-team">{player.team_name}</span>
                  <strong className="stats-detail-keeper-score">{displayScore(player)}{isKeeperRanking && (
                    <small className="stats-detail-rating-count">
                      {awards?.goalkeepers[player.id]?.count ?? 0} {(awards?.goalkeepers[player.id]?.count ?? 0) === 1 ? "voto" : "voti"} · GS/gara: {awards?.goalkeepers[player.id]?.goalsConcededPerMatch === null
                        ? "n/d"
                        : (awards?.goalkeepers[player.id]?.goalsConcededPerMatch ?? 0).toLocaleString("it-IT", { maximumFractionDigits: 2 })}
                    </small>
                  )}</strong>
                  </a>
                  {isKeeperRanking && (awards?.goalkeepers[player.id]?.votes.length ?? 0) > 0 ? (
                    <details className="stats-keeper-match-history">
                      <summary>Voti per partita · {awards?.goalkeepers[player.id]?.count ?? 0} gare valutate</summary>
                      <div className="stats-keeper-match-history__list">
                        {awards?.goalkeepers[player.id]?.votes.map((vote) => (
                          <div className="stats-keeper-match-history__match" key={vote.matchId}>
                            <span>{vote.matchday ? vote.matchday + " · " : ""}{vote.opponentTeamId ? "vs " + (data?.teamNames[vote.opponentTeamId] ?? "Avversario") : "Partita"} · {new Date(vote.kickoffAt).toLocaleDateString("it-IT")}</span>
                            <strong>{vote.rating}/5</strong>
                            <small>GS: {vote.goalsConceded ?? "n/d"}</small>
                          </div>
                        ))}
                      </div>
                    </details>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState title="Nessun record disponibile" text="Non ci sono ancora valori registrati per questa statistica nelle competizioni selezionate." />
        )}
      </div>
      <SponsorWatermarkStrip />
    </PageShell>
  );
}
