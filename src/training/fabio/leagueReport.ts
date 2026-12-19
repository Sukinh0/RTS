import type { FabioTally } from './evolution';
import { FABIO_GENES } from './genome';
import type { LeagueState } from './league';
import { profileById, PROFILES, type Profile } from './profiles';
import type { Quality } from './score';

const PART_NAMES: Record<keyof Quality, string> = {
  untouched: 'não ser atingido', losses: 'poucas perdas', economy: 'economia', buildings: 'construções', kills: 'abates', vision: 'visão do mapa', speed: 'vitória rápida',
};
const goalOf = (profile: Profile) => (Object.keys(PART_NAMES) as (keyof Quality)[])
  .sort((a, b) => profile.goal[b] - profile.goal[a]).slice(0, 2).map((key) => PART_NAMES[key]).join(' e ');
const nameOf = (id: string) => profileById(id)!.name;
const score = (t: FabioTally) => `${t.wins} / ${t.losses} / ${t.draws}`;
const sides = (t: FabioTally) => `${t.winsBlue} / ${t.winsRed}`;

export function renderLeagueReport(state: LeagueState, elapsedSeconds: number, running: boolean, redWeight = 0.5): string {
  const standings = PROFILES.map((profile) => {
    const c = state.contenders[profile.id];
    return `<tr${profile.id === state.leader ? ' class="leader"' : ''}><td>${profile.name}${profile.id === state.leader ? ' (líder)' : ''}</td><td>${profile.idea}</td><td>${goalOf(profile)}</td><td>${c.reigns}</td><td>${c.failedChallenges}</td></tr>`;
  }).join('');
  const yard = (label: string, y: LeagueState['yardstick']) => (y
    ? `<tr><td>${label}</td><td>${score(y.againstOldAI)}</td><td>${sides(y.againstOldAI)}</td><td>${score(y.againstOriginal)}</td></tr>` : '');
  const matches = state.history.slice(-60).reverse().map((h) => `<tr${h.outcome === 'nova lideranca' ? ' class="leader"' : ''}><td>${h.generation}</td><td>${nameOf(h.leader)}</td><td>${nameOf(h.challenger)} (${h.attempt}ª)</td><td>${score(h.duel)}</td><td>${h.outcome === 'nova lideranca' ? `${nameOf(h.challenger)} assume a liderança` : h.outcome === 'lider venceu' ? 'líder venceu, vem o próximo' : 'segue tentando'}</td></tr>`).join('');
  const genes = FABIO_GENES.map((gene) => `<tr><td>${gene.label}</td>${PROFILES.map((p) => `<td>${state.contenders[p.id].tuning[gene.key]}</td>`).join('')}</tr>`).join('');
  const KINDS = [['aberto', 'Aberto'], ['gargalo', 'Com gargalos'], ['agua', 'Muita água']] as const;
  const rate = (t?: { games: number; wins: number }) => (t && t.games ? `${Math.round((t.wins / t.games) * 100)}% (${t.games})` : '-');
  const byMap = PROFILES.map((p) => `<tr><td>${p.name}</td>${KINDS.map(([k]) => `<td>${rate(state.mapStats?.[p.id]?.[k])}</td>`).join('')}</tr>`).join('');
  const hall = (state.hall ?? []).map((h) => `<tr><td>${nameOf(h.id)}</td><td>geração ${h.generation}</td></tr>`).join('')
    || '<tr><td colspan="2">vazio até a primeira troca de liderança</td></tr>';
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8">${running ? '<meta http-equiv="refresh" content="20">' : ''}
<title>Liga dos perfis</title><style>body{font:15px system-ui,sans-serif;max-width:900px;margin:24px auto;padding:0 12px}table{border-collapse:collapse;width:100%;margin:8px 0 24px}td,th{border:1px solid #ddd;padding:5px 8px;text-align:left}.leader{background:#fff7e6}</style>
<h1>Liga dos perfis</h1><p>${running ? 'Treinando (a página se atualiza sozinha).' : 'Treino parado.'} Geração <b>${state.generation}</b> · <b>${state.totalMatches}</b> partidas · <b>${state.crownChanges}</b> troca(s) de liderança · <b>${state.defendedRounds}</b> rodada(s) completa(s) sem troca · ${Math.round(elapsedSeconds / 60)} min nesta sessão. Peso do lado vermelho nesta sessão: <b>${Math.round(redWeight * 100)}%</b>.</p>
<h2>Líder: ${nameOf(state.leader)}</h2>
<table><tr><th>Perfil</th><th>Ideia</th><th>Objetivo no treino</th><th>Vezes líder</th><th>Desafios perdidos</th></tr>${standings}</table>
<h2>O líder fora da liga</h2><p>Sempre nas mesmas partidas, que o treino nunca usa. A IA antiga não participa do treino: é a prova de fora. Valores em vitórias / derrotas / empates.</p>
<table><tr><th>Quem</th><th>Contra a IA antiga</th><th>Vitórias azul / vermelho</th><th>Contra o Fabio original</th></tr>${yard('Ponto de partida (Fabio original)', state.initialYardstick)}${yard('Líder atual', state.yardstick)}</table>
<h2>Vitórias por tipo de mapa</h2><p>Cada perfil como desafiante, em todas as partidas de treino e de título. Taxa de vitórias (partidas).</p>
<table><tr><th>Perfil</th>${KINDS.map(([, label]) => `<th>${label}</th>`).join('')}</tr>${byMap}</table>
<h2>Hall da Fama</h2><p>Líderes que caíram, congelados. Cada desafiante joga contra eles um pouco a cada geração.</p><table>${hall}</table>
<h2>Disputas (as 60 mais recentes)</h2><table><tr><th>Geração</th><th>Líder</th><th>Desafiante (tentativa)</th><th>V / D / E do desafiante</th><th>Resultado</th></tr>${matches}</table>
<h2>Como cada um joga agora</h2><table><tr><th>Decisão</th>${PROFILES.map((p) => `<th>${p.name}</th>`).join('')}</tr>${genes}</table></html>`;
}
