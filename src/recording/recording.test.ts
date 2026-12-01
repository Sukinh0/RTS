import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Simulation } from '../core/game/Simulation';
import { recordingId } from './browserSink';
import { appendRecording } from './devServerPlugin';
import { recordMatch } from './MatchRecorder';

function recorded(seed = 7) {
  const simulation = new Simulation(seed, true);
  const lines: Array<Record<string, unknown>> = [];
  recordMatch(simulation, 'blue', { write: (line) => lines.push(JSON.parse(line) as Record<string, unknown>) });
  return { simulation, lines };
}

describe('match recording', () => {
  it('keeps nothing until the player gives an order', () => {
    const { simulation, lines } = recorded();
    for (let i = 0; i < 20; i += 1) simulation.advance(1000);
    expect(lines).toEqual([]);
  });

  it('records player orders with where the unit was, plus periodic pictures', () => {
    const { simulation, lines } = recorded();
    const worker = simulation.entities.get('blue-worker-1')!;
    const from = [worker.x, worker.y];
    simulation.issueCommand({ type: 'move', team: 'blue', unitId: worker.id, destination: [worker.x + 3, worker.y] });
    for (let i = 0; i < 11; i += 1) simulation.advance(1000);
    expect(lines.map((line) => line.t)).toEqual(['inicio', 'estado', 'ordem', 'estado', 'estado']);
    expect(lines[2]).toMatchObject({ aceita: true, comando: { type: 'move', unitId: worker.id } });
    expect((lines[2].quem as unknown[]).slice(2, 4)).toEqual(from);
  });

  it('ignores the computer and orders the game raises on its own', () => {
    const { simulation, lines } = recorded();
    simulation.issueCommand({ type: 'produce', team: 'blue', buildingId: 'blue-base', unitKind: 'worker' });
    for (let i = 0; i < 90; i += 1) simulation.advance(1000);
    expect(lines.filter((line) => line.t === 'ordem')).toHaveLength(1);
  });

  it('closes the file with a last picture and the result, only once', () => {
    const { simulation, lines } = recorded();
    simulation.issueCommand({ type: 'set-rally-point', team: 'blue', buildingId: 'blue-base', point: null });
    const advance = () => simulation.advance(1000);
    advance();
    simulation.result = { winner: 'blue' } as Simulation['result'];
    advance();
    advance();
    expect(lines.slice(-2).map((line) => line.t)).toEqual(['estado', 'fim']);
    expect(lines.filter((line) => line.t === 'fim')).toHaveLength(1);
  });

  it('does not change the match', () => {
    const plain = new Simulation(7, true);
    const { simulation, lines } = recorded();
    simulation.issueCommand({ type: 'set-rally-point', team: 'blue', buildingId: 'blue-base', point: null });
    plain.issueCommand({ type: 'set-rally-point', team: 'blue', buildingId: 'blue-base', point: null });
    for (let i = 0; i < 120; i += 1) { simulation.advance(1000); plain.advance(1000); }
    expect(simulation.teams).toEqual(plain.teams);
    expect(simulation.entities.all()).toEqual(plain.entities.all());
    expect(lines.length).toBeGreaterThan(20);
  });

  it('appends only well-formed batches to a file named after the match', () => {
    const directory = mkdtempSync(join(tmpdir(), 'gravacao-'));
    const id = recordingId(new Date(2026, 10, 30, 12, 40, 5), 0.5);
    expect(appendRecording(directory, JSON.stringify({ id, linhas: ['{"a":1}'] }))).toBe(true);
    expect(appendRecording(directory, JSON.stringify({ id, linhas: ['{"a":2}'] }))).toBe(true);
    expect(appendRecording(directory, JSON.stringify({ id: '../fora', linhas: ['x'] }))).toBe(false);
    expect(appendRecording(directory, 'nada')).toBe(false);
    expect(readdirSync(directory)).toEqual([`partida-${id}.jsonl`]);
    expect(readFileSync(join(directory, `partida-${id}.jsonl`), 'utf8')).toBe('{"a":1}\n{"a":2}\n');
  });
});
