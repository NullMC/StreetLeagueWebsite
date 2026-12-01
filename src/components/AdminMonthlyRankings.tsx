import { useState } from "react";
import {
  buildMonthlyRankings, currentRomeMonth, monthInputValue, monthTitle, parseMonthInput,
  type MonthlyRankingsReport,
} from "../lib/monthlyRankings";

/**
 * Internal monthly rankings for the graphic designer: back office only, nothing is published.
 * The file is built in the browser from the same data and ordering as the statistics page,
 * limited to the matches of the chosen month.
 */
export function AdminMonthlyRankings() {
  const [month, setMonth] = useState(() => monthInputValue(currentRomeMonth()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<MonthlyRankingsReport | null>(null);
  const key = parseMonthInput(month);

  async function generate(download: boolean) {
    if (!key) { setError("Scegli un mese valido."); return; }
    setBusy(true); setError("");
    try {
      const built = await buildMonthlyRankings(key);
      setReport(built);
      if (download) {
        // UTF-8 BOM so accented names open correctly in Notepad and other editors.
        const blob = new Blob(["﻿" + built.text], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = built.fileName;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Impossibile generare le classifiche.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sl-admin__card admin-monthly-rankings">
      <div className="admin-resource__head">
        <div>
          <span className="eyebrow">Uso interno · non pubblicato</span>
          <h2>Classifiche mensili</h2>
        </div>
      </div>
      <p className="admin-help-text">
        Le stesse classifiche della pagina Statistiche (miglior marcatore, MVP, miglior portiere e miglior membro staff),
        divise per competizione e calcolate <strong>solo sulle partite del mese scelto</strong>, non sull’intero torneo.
        Il file serve al grafico: non compare in nessuna pagina pubblica.
      </p>
      <div className="admin-monthly-rankings__controls">
        <label>
          <span>Mese</span>
          <input type="month" value={month} max={monthInputValue(currentRomeMonth())}
            onChange={(event) => { setMonth(event.target.value); setReport(null); setError(""); }} />
        </label>
        <button type="button" className="btn btn--primary" disabled={busy || !key} onClick={() => void generate(true)}>
          {busy ? "Calcolo in corso…" : "Scarica classifiche (.txt)"}
        </button>
        <button type="button" className="btn btn--ghost" disabled={busy || !key} onClick={() => void generate(false)}>
          Anteprima
        </button>
      </div>
      {error && <p className="admin-error" role="alert">{error}</p>}
      {report && (
        <>
          <p className="admin-message" role="status">
            {key ? monthTitle(key) : ""}: {report.matches} {report.matches === 1 ? "partita" : "partite"} ({report.finished} concluse)
            in {report.groups} {report.groups === 1 ? "competizione" : "competizioni"} · file {report.fileName}
          </p>
          <pre className="admin-monthly-rankings__preview">{report.text}</pre>
        </>
      )}
    </section>
  );
}
