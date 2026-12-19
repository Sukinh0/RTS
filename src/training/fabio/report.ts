import { FABIO_ORIGINAL } from '../../core/ai/FabioController';
import type { FabioState, FabioTally } from './evolution';
import { FABIO_GENES } from './genome';

const percent = (value: number) => `${Math.round(value * 100)}%`;

function chart(state: FabioState): string {
  const points = state.history;
  if (points.length === 0) return '<p>Aguardando a primeira geração.</p>';
  const x = (i: number) => 40 + (points.length === 1 ? 0 : i * 720 / (points.length - 1));
  const y = (value: number) => 220 - value * 200;
  const line = (color: string, pick: (t: FabioTally) => number) => `<polyline fill="none" stroke="${color}" stroke-width="2" points="${points.map((p, i) => `${x(i)},${y(pick(p.benchmark))}`).join(' ')}"/>`
    + points.map((p, i) => `<circle cx="${x(i)}" cy="${y(pick(p.benchmark))}" r="2.5" fill="${color}"/>`).join('');
  const grid = [0, 0.25, 0.5, 0.75, 1].map((v) => `<line x1="40" x2="760" y1="${y(v)}" y2="${y(v)}" stroke="#ddd"/><text x="4" y="${y(v) + 4}" font-size="11">${percent(v)}</text>`).join('');
  return `<svg viewBox="0 0 780 235" role="img" aria-label="Evolução da campeã por geração">${grid}${
    line('#1668dc', (t) => t.wins / t.games)}${line('#d46b08', (t) => t.losses / t.games)}${line('#389e0d', (t) => t.winQuality)}</svg>
  <p><span style="color:#1668dc">&#9632;</span> vitórias &nbsp; <span style="color:#d46b08">&#9632;</span> derrotas &nbsp; <span style="color:#389e0d">&#9632;</span> quão convincentes são as vitórias</p>`;
}

function row(label: string, t: FabioTally | null): string {
  if (!t) return '';
  return `<tr><td>${label}</td><td>${t.wins} / ${t.losses} / ${t.draws}</td><td>${t.winsBlue} / ${t.winsRed}</td><td>${percent(t.winQuality)}</td></tr>`;
}

/** Where the training stands, in plain words: how far it is, when it last improved, how it is going. */
function progress(state: FabioState, elapsedSeconds: number): string {
  const history = state.history;
  if (history.length === 0) return '';
  const lastPromotion = history.map((h) => h.promoted).lastIndexOf(true);
  const since = lastPromotion < 0 ? history.length : history.length - 1 - lastPromotion;
  const last = history[history.length - 1];
  const draws = last.benchmark.games > 0 ? last.benchmark.draws / last.benchmark.games : 0;
  const perHour = elapsedSeconds > 60 ? Math.round(state.totalMatches / (elapsedSeconds / 3600)) : null;
  const recent = history.slice(-8).reverse().map((h) => `<tr><td>${h.generation}</td><td>${h.promoted ? 'sim' : 'não'}</td><td>${h.championVersion}</td><td>${h.benchmark.wins} / ${h.benchmark.losses} / ${h.benchmark.draws}</td><td>${percent(h.benchmark.winQuality)}</td></tr>`).join('');
  const note = since >= 8 ? ' <b>Parada há muito tempo: vale mudar algo.</b>' : since >= 4 ? ' Sem melhora há algumas gerações.' : '';
  return `<h2>Andamento</h2><ul><li>Gerações desde a última nova campeã: <b>${since}</b>.${note}</li>
<li>Empates na régua da última geração: <b>${percent(draws)}</b>.</li>${perHour ? `<li>Ritmo: cerca de <b>${perHour}</b> partidas por hora.</li>` : ''}</ul>
<table><tr><th>Geração</th><th>Nova campeã</th><th>Versão</th><th>Régua V / D / E</th><th>Vitória convincente</th></tr>${recent}</table>`;
}

function maps(state: FabioState): string {
  const rows = Object.entries(state.mapStats ?? {}).flatMap(([who, table]) => Object.entries(table).map(([kind, t]) => t.games === 0 ? '' :
    `<tr><td>${who}</td><td>${kind}</td><td>${t.games}</td><td>${percent(t.wins / t.games)}</td><td>${percent(t.draws / t.games)}</td></tr>`)).join('');
  return rows ? `<h2>Por tipo de mapa (partidas de treino)</h2><table><tr><th>Quem</th><th>Mapa</th><th>Partidas</th><th>Vitórias</th><th>Empates</th></tr>${rows}</table>` : '';
}

export function renderFabioReport(state: FabioState, elapsedSeconds: number, running: boolean, name = 'Fabio'): string {
  const genes = FABIO_GENES.map((gene) => {
    const now = state.champion[gene.key];
    const before = (state.start ?? FABIO_ORIGINAL)[gene.key];
    return `<tr${now === before ? '' : ' class="changed"'}><td>${gene.label}</td><td>${before}</td><td>${now}</td></tr>`;
  }).join('');
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8">${running ? '<meta http-equiv="refresh" content="20">' : ''}
<title>Treino da ${name}</title><style>body{font:15px system-ui,sans-serif;max-width:820px;margin:24px auto;padding:0 12px}table{border-collapse:collapse;width:100%;margin:8px 0 24px}td,th{border:1px solid #ddd;padding:5px 8px;text-align:left}.changed{background:#fff7e6}svg{width:100%}</style>
<h1>Treino da ${name}</h1><p>${running ? 'Treinando (a página se atualiza sozinha).' : 'Treino parado.'} Geração <b>${state.generation}</b> · <b>${state.totalMatches}</b> partidas · nova campeã <b>${state.championVersion}</b> vez(es) · ${Math.round(elapsedSeconds / 60)} min nesta sessão.</p>
${progress(state, elapsedSeconds)}
<h2>A campeã contra o Fabio original</h2><p>Sempre nas mesmas partidas, que o treino nunca usa.</p>${chart(state)}
<table><tr><th>Régua fixa</th><th>V / D / E</th><th>Vitórias azul / vermelho</th><th>Vitória convincente</th></tr>${row('Ponto de partida contra o Fabio original', state.initialBenchmark)}${row('Campeã atual contra o Fabio original', state.benchmark)}${row('Ponto de partida contra a IA antiga', state.initialOldAI ?? null)}${row('Campeã atual contra a IA antiga', state.oldAI ?? null)}</table>${maps(state)}
<h2>O que mudou no jeito de jogar</h2><table><tr><th>Decisão</th><th>Original</th><th>Campeã</th></tr>${genes}</table></html>`;
}
