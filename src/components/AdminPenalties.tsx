import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { getActiveCompetitions, getTeamPenalties, getTeams } from "../lib/api";
import { ensureFreshAdminSession } from "../lib/admin";
import { supabase } from "../lib/supabase";
import type { Competition, Team, TeamPenalty } from "../types";

const MIGRATION_HINT = "Esegui prima la migrazione SQL supabase/36_team_penalties.sql in Supabase.";

const describe = (cause: unknown) => {
  const text = cause && typeof cause === "object" && "message" in cause ? String(cause.message) : "Operazione non riuscita.";
  return /team_penalties|schema cache/.test(text) ? MIGRATION_HINT : text;
};
const when = (iso: string) =>
  new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Rome" }).format(new Date(iso));
const pointsLabel = (points: number) => points + (points === 1 ? " punto" : " punti");

/**
 * "Penalizzazioni" section: points taken away from a team in the standings of an active
 * competition. The public standings subtract them and list the reasons under the table.
 */
export function AdminPenalties({ canWrite }: { canWrite: boolean }) {
  const [competitions, setCompetitions] = useState<Competition[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [penalties, setPenalties] = useState<TeamPenalty[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [competitionId, setCompetitionId] = useState("");
  const [teamId, setTeamId] = useState("");
  const [points, setPoints] = useState("1");
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [active, allTeams, allPenalties] = await Promise.all([getActiveCompetitions(), getTeams(), getTeamPenalties()]);
      setCompetitions(active);
      setTeams(allTeams);
      setPenalties(allPenalties);
      setCompetitionId((current) => (active.some((competition) => competition.id === current) ? current : active[0]?.id ?? ""));
    } catch (cause) {
      setError(describe(cause));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const registeredTeams = useMemo(
    () => teams.filter((team) => team.competition_ids?.includes(competitionId)),
    [teams, competitionId],
  );
  useEffect(() => {
    if (teamId && !registeredTeams.some((team) => team.id === teamId)) setTeamId("");
  }, [registeredTeams, teamId]);

  const activeIds = new Set(competitions.map((competition) => competition.id));
  const visible = penalties
    .filter((penalty) => activeIds.has(penalty.competition_id))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const competitionName = (id: string) => competitions.find((competition) => competition.id === id)?.name ?? "—";
  const teamName = (id: string) => teams.find((team) => team.id === id)?.name ?? "Squadra non disponibile";
  const totalFor = (competition: string, team: string) =>
    penalties.filter((penalty) => penalty.competition_id === competition && penalty.team_id === team).reduce((sum, penalty) => sum + penalty.points, 0);

  async function add(event: FormEvent) {
    event.preventDefault();
    const value = Number(points);
    const text = reason.trim();
    if (!competitionId || !teamId) { setError("Seleziona la competizione e la squadra."); return; }
    if (!Number.isInteger(value) || value < 1 || value > 99) { setError("I punti di penalizzazione devono essere un numero intero tra 1 e 99."); return; }
    if (text.length < 3) { setError("Scrivi il motivo della penalizzazione (almeno 3 caratteri)."); return; }
    const name = teamName(teamId);
    if (!window.confirm(`Togliere ${pointsLabel(value)} a ${name} nella classifica di ${competitionName(competitionId)}?`)) return;
    setBusy("add"); setError(""); setMessage("");
    try {
      if (!supabase) throw new Error("Supabase non configurato.");
      await ensureFreshAdminSession();
      const { error: insertError } = await supabase
        .from("team_penalties")
        .insert({ competition_id: competitionId, team_id: teamId, points: value, reason: text });
      if (insertError) throw insertError;
      setMessage(`Penalizzazione registrata: −${pointsLabel(value)} a ${name}. La classifica pubblica è già aggiornata.`);
      setReason(""); setPoints("1");
      await load();
    } catch (cause) {
      setError(describe(cause));
    } finally {
      setBusy("");
    }
  }

  async function remove(penalty: TeamPenalty) {
    const name = teamName(penalty.team_id);
    if (!window.confirm(`Eliminare la penalizzazione di ${pointsLabel(penalty.points)} a ${name} ("${penalty.reason}")? I punti torneranno in classifica.`)) return;
    setBusy(penalty.id); setError(""); setMessage("");
    try {
      if (!supabase) throw new Error("Supabase non configurato.");
      await ensureFreshAdminSession();
      const { error: deleteError } = await supabase.from("team_penalties").delete().eq("id", penalty.id);
      if (deleteError) throw deleteError;
      setMessage(`Penalizzazione di ${name} eliminata.`);
      await load();
    } catch (cause) {
      setError(describe(cause));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="admin-resource admin-penalties">
      <div className="sl-admin__stats">
        <div className="sl-admin__stat"><span>Competizioni attive</span><strong>{loading ? "—" : competitions.length}</strong></div>
        <div className="sl-admin__stat"><span>Penalizzazioni</span><strong>{loading ? "—" : visible.length}</strong></div>
        <div className="sl-admin__stat"><span>Punti tolti</span><strong>{loading ? "—" : visible.reduce((sum, penalty) => sum + penalty.points, 0)}</strong></div>
        <div className="sl-admin__stat"><span>Permessi</span><strong data-tone={canWrite ? "ok" : "muted"}>{canWrite ? "Scrittura" : "Sola lettura"}</strong></div>
      </div>

      <section className="sl-admin__card">
        <div className="admin-resource__head">
          <div><span className="eyebrow">Classifiche</span><h2>Nuova penalizzazione</h2></div>
        </div>
        <p className="admin-help-text">
          I punti vengono sottratti dalla classifica della competizione scelta. Sul sito la squadra mostra il segno −N accanto al nome
          e sotto la classifica compare il motivo. Una squadra può ricevere più penalizzazioni: si sommano.
        </p>
        {canWrite ? (
          !loading && !competitions.length ? (
            <p className="admin-help-text">Nessuna competizione attiva: le penalizzazioni si possono assegnare solo nelle competizioni attive.</p>
          ) : (
            <form className="admin-form" onSubmit={(event) => void add(event)}>
              <div className="admin-form__grid">
                <label>Competizione
                  <select value={competitionId} onChange={(event) => setCompetitionId(event.target.value)} required disabled={loading || Boolean(busy)}>
                    {competitions.map((competition) => <option key={competition.id} value={competition.id}>{competition.name}</option>)}
                  </select>
                </label>
                <label>Squadra
                  <select value={teamId} onChange={(event) => setTeamId(event.target.value)} required disabled={loading || Boolean(busy) || !registeredTeams.length}>
                    <option value="">{registeredTeams.length ? "Seleziona" : "Nessuna squadra iscritta"}</option>
                    {registeredTeams.map((team) => {
                      const total = totalFor(competitionId, team.id);
                      return <option key={team.id} value={team.id}>{team.name}{total ? ` (già −${total})` : ""}</option>;
                    })}
                  </select>
                </label>
                <label>Punti da togliere
                  <input type="number" min={1} max={99} step={1} value={points} onChange={(event) => setPoints(event.target.value)} required disabled={Boolean(busy)} />
                </label>
                <label>Motivo
                  <input type="text" maxLength={200} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="es. Mancata presentazione alla 5ª giornata" required disabled={Boolean(busy)} />
                </label>
              </div>
              <div className="admin-actions">
                <button className="btn btn--primary" type="submit" disabled={loading || Boolean(busy) || !teamId}>
                  {busy === "add" ? "Salvataggio…" : "Assegna penalizzazione"}
                </button>
              </div>
            </form>
          )
        ) : (
          <p className="admin-help-text">Solo gli amministratori possono assegnare o eliminare penalizzazioni.</p>
        )}
        {error && <p className="admin-error" role="alert">{error}</p>}
        {message && <p className="admin-message" role="status">{message}</p>}
      </section>

      <section className="sl-admin__card">
        <div className="admin-resource__head">
          <div><span className="eyebrow">Competizioni attive</span><h2>Penalizzazioni assegnate</h2></div>
        </div>
        {loading ? <p className="admin-help">Caricamento penalizzazioni…</p> : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Competizione</th><th>Squadra</th><th>Punti</th><th>Motivo</th><th>Assegnata</th>{canWrite && <th>Azioni</th>}</tr></thead>
              <tbody>
                {!visible.length && <tr><td colSpan={canWrite ? 6 : 5} className="admin-message">Nessuna penalizzazione nelle competizioni attive.</td></tr>}
                {visible.map((penalty) => (
                  <tr key={penalty.id}>
                    <td>{competitionName(penalty.competition_id)}</td>
                    <td><strong>{teamName(penalty.team_id)}</strong><br /><small>Totale: −{totalFor(penalty.competition_id, penalty.team_id)}</small></td>
                    <td>−{penalty.points}</td>
                    <td>{penalty.reason}</td>
                    <td>{when(penalty.created_at)}</td>
                    {canWrite && (
                      <td>
                        <div className="admin-actions">
                          <button type="button" className="btn btn--danger btn--small" disabled={Boolean(busy)} onClick={() => void remove(penalty)}>
                            {busy === penalty.id ? "Eliminazione…" : "Elimina"}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
