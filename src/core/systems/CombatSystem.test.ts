import { describe, expect, it } from 'vitest';
import { BALANCE } from '../../config/balance';
import { FIXED_STEP_MS, TICKS_PER_SECOND } from '../../config/runtime';
import { Simulation } from '../game/Simulation';
import { strikePauseTicks } from './CombatSystem';

describe('simultaneous combat resolution', () => {
  it('allows both sides to attack in the same tick', () => {
    const simulation = new Simulation(1);
    const blue = simulation.entities.spawnUnit('blue', 'soldier', 30, 99);
    const red = simulation.entities.spawnUnit('red', 'soldier', 32, 99);
    blue.hp = 4;
    red.hp = 4;
    simulation.fog.update();
    expect(simulation.combat.update(0)).toBe(2);
    expect(simulation.entities.get(blue.id)).toBeUndefined();
    expect(simulation.entities.get(red.id)).toBeUndefined();
  });
});

describe('Fase 7 — Combate e atributos das tropas', () => {
  it('dano correto: soldado causa 4 e arqueiro causa 8', () => {
    const simulation = new Simulation(1);
    const blueSoldier = simulation.entities.spawnUnit('blue', 'soldier', 28, 99);
    const redSoldier = simulation.entities.spawnUnit('red', 'soldier', 30, 99);
    simulation.fog.update();
    expect(redSoldier.hp).toBe(BALANCE.units.soldier.hp);
    redSoldier.hp = redSoldier.maxHp = 18; // a sturdy dummy for the damage numbers below

    const attackRes = simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: blueSoldier.id, targetId: redSoldier.id,
    });
    expect(attackRes).toEqual({ accepted: true });
    expect(redSoldier.hp).toBe(14); // 18 - 4

    // Archer damage test
    const blueArcher = simulation.entities.spawnUnit('blue', 'archer', 28, 98);
    simulation.fog.update();
    const attackRes2 = simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: blueArcher.id, targetId: redSoldier.id,
    });
    expect(attackRes2).toEqual({ accepted: true });
    expect(redSoldier.hp).toBe(6); // 14 - 8
  });

  it('operário causa 4 de dano adjacente; unidades sem dano não podem atacar', () => {
    const simulation = new Simulation(1);
    const worker = simulation.entities.get('blue-worker-1')!;
    const enemy = simulation.entities.spawnUnit('red', 'soldier', 26, 99);
    simulation.fog.update();

    const res = simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: worker.id, targetId: enemy.id,
    });
    expect(res).toEqual({ accepted: true });
    expect(enemy.hp).toBe(BALANCE.units.soldier.hp - 4);

    const shieldbearer = simulation.entities.spawnUnit('blue', 'shieldbearer', 25, 98);
    const res2 = simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: shieldbearer.id, targetId: enemy.id,
    });
    expect(res2).toEqual({ accepted: false, reason: 'cannot-attack' });

    const scout = simulation.entities.spawnUnit('blue', 'scout', 25, 97);
    const res3 = simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: scout.id, targetId: enemy.id,
    });
    expect(res3).toEqual({ accepted: false, reason: 'cannot-attack' });
  });

  it('operário em alerta reage a inimigo adjacente usando o cooldown normal', () => {
    const simulation = new Simulation(1);
    const worker = simulation.entities.get('blue-worker-1')!;
    const enemy = simulation.entities.spawnUnit('red', 'soldier', 26, 99);
    // Workers start passive; the automatic blow needs another stance.
    if (worker.category !== 'unit') throw new Error('Expected a worker unit');
    worker.stance = 'alert';
    simulation.fog.update();

    expect(simulation.combat.update(0)).toBe(2);
    expect(enemy.hp).toBe(BALANCE.units.soldier.hp - 4);
    expect(worker.hp).toBe(6);
    expect(simulation.combat.update(1)).toBe(0);
  });

  it('alcance correto: respeita limite de alcance e rejeita fora de alcance', () => {
    const simulation = new Simulation(1);
    const soldier = simulation.entities.spawnUnit('blue', 'soldier', 28, 99);
    // Target at dist 3 (visible because vision is 5, but outside range 2)
    const enemyFar = simulation.entities.spawnUnit('red', 'soldier', 31, 99);
    simulation.fog.update();

    const res = simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: soldier.id, targetId: enemyFar.id,
    });
    expect(res).toEqual({ accepted: false, reason: 'out-of-range' });

    // Target at dist 2 (range of soldier)
    const enemyInRange = simulation.entities.spawnUnit('red', 'soldier', 30, 99);
    simulation.fog.update();
    const res2 = simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: soldier.id, targetId: enemyInRange.id,
    });
    expect(res2).toEqual({ accepted: true });

    // Archer range 4
    const archer = simulation.entities.spawnUnit('blue', 'archer', 27, 95);
    const archerEnemyDist4 = simulation.entities.spawnUnit('red', 'soldier', 27, 99); // dist 4 <= 4
    simulation.fog.update();
    expect(simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: archer.id, targetId: archerEnemyDist4.id,
    })).toEqual({ accepted: true });
  });

  it('cooldown impede novo ataque até expirar, mas a tropa pode andar após a pausa do golpe', () => {
    const simulation = new Simulation(1);
    const soldier = simulation.entities.spawnUnit('blue', 'soldier', 28, 99);
    const enemy = simulation.entities.spawnUnit('red', 'soldier', 29, 99);
    simulation.fog.update();
    const attack = { type: 'attack', team: 'blue', unitId: soldier.id, targetId: enemy.id } as const;

    expect(simulation.issueCommand(attack)).toEqual({ accepted: true });
    expect(simulation.issueCommand(attack)).toEqual({ accepted: false, reason: 'cooldown' });

    // The march order is taken at once; the first step waits for the strike pause.
    expect(simulation.issueCommand({
      type: 'move', team: 'blue', unitId: soldier.id, destination: [20, 99],
    })).toEqual({ accepted: true });
    const pause = strikePauseTicks('soldier');
    for (let i = 0; i < pause - 1; i += 1) simulation.advance(FIXED_STEP_MS);
    expect(soldier.x).toBe(28);
    simulation.advance(FIXED_STEP_MS);
    expect(soldier.x).toBe(27);
    // The attack itself is still on cooldown.
    expect(soldier.cooldownUntilTick).toBe(BALANCE.units.soldier.cooldownSeconds * TICKS_PER_SECOND);
  });

  it('morte em HP <= 0 remove a unidade do EntityStore', () => {
    const simulation = new Simulation(1);
    const archer = simulation.entities.spawnUnit('blue', 'archer', 28, 99);
    // Scout has 8 HP, archer deals 8 damage -> 1 shot kill
    const scout = simulation.entities.spawnUnit('red', 'scout', 29, 99);
    simulation.fog.update();
    expect(scout.hp).toBe(8);

    simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: archer.id, targetId: scout.id,
    });

    expect(simulation.entities.get(scout.id)).toBeUndefined();
    expect(simulation.entities.atCell(29, 99)).toBeUndefined();
  });

  it('autoataque só ataca inimigos visíveis e respeita fog', () => {
    const simulation = new Simulation(1);
    const redSoldier = simulation.entities.spawnUnit('red', 'soldier', 170, 99);
    simulation.fog.update();

    // Enemy in fog (not visible to blue)
    expect(simulation.fog.isEntityVisible('blue', redSoldier)).toBe(false);

    const blueSoldier = simulation.entities.spawnUnit('blue', 'soldier', 28, 99);
    expect(simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: blueSoldier.id, targetId: redSoldier.id,
    })).toEqual({ accepted: false, reason: 'target-not-visible' });

    // Red soldier placed close to blue base (visible)
    const redNearby = simulation.entities.spawnUnit('red', 'soldier', 29, 99);
    simulation.fog.update();
    expect(simulation.fog.isEntityVisible('blue', redNearby)).toBe(true);

    // Auto-attack on simulation tick
    simulation.advance(FIXED_STEP_MS);
    expect(redNearby.hp).toBe(BALANCE.units.soldier.hp - 4); // Blue soldier auto-attacked redNearby!
  });

  it('ordem manual tem prioridade sobre autoalvo', () => {
    const simulation = new Simulation(1);
    const soldier = simulation.entities.spawnUnit('blue', 'soldier', 28, 99);
    // Target A: closer (dist 1) with lower HP
    const targetA = simulation.entities.spawnUnit('red', 'soldier', 29, 99);
    targetA.hp = 10;
    // Target B: further (dist 2) with higher HP
    const targetB = simulation.entities.spawnUnit('red', 'soldier', 30, 99);
    targetB.hp = 18;
    simulation.fog.update();

    // Issue manual attack order targeting B
    expect(simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: soldier.id, targetId: targetB.id,
    })).toEqual({ accepted: true });

    // Target B took damage, not target A
    expect(targetB.hp).toBe(14);
    expect(targetA.hp).toBe(10);
  });

  it('Scenario 001 — quem chega ao alcance golpeia no mesmo instante que o alvo', () => {
    // Soldado A anda casa a casa até o alcance de B.
    // Andar não gasta a recarga de ataque: os dois golpeiam.
    const simulation = new Simulation(1);
    const soldierA = simulation.entities.spawnUnit('blue', 'soldier', 26, 99);
    const soldierB = simulation.entities.spawnUnit('red', 'soldier', 30, 99);
    simulation.fog.update();

    // Distance is 4 (> range 2). Neither can attack yet.
    expect(simulation.issueCommand({
      type: 'move', team: 'blue', unitId: soldierA.id, destination: [28, 99],
    })).toEqual({ accepted: true });

    simulation.advance(FIXED_STEP_MS);
    expect(soldierA.x).toBe(27);
    expect([soldierA.hp, soldierB.hp]).toEqual([BALANCE.units.soldier.hp, BALANCE.units.soldier.hp]);

    for (let i = 0; i < 6; i += 1) simulation.advance(FIXED_STEP_MS);
    expect(soldierA.x).toBe(28);
    expect([soldierA.hp, soldierB.hp]).toEqual([BALANCE.units.soldier.hp - 4, BALANCE.units.soldier.hp - 4]);
  });

  it('Scenario 002 — operário emboscado na fog', () => {
    // Operário entra em área desconhecida.
    // Descobre inimigos.
    // Civil: andar ainda o deixa ocupado, sem recuar imediatamente.
    // Inimigo disponível pode atacar.
    const simulation = new Simulation(1);
    const worker = simulation.entities.get('blue-worker-1')!;
    const redSoldier = simulation.entities.spawnUnit('red', 'soldier', 31, 99);
    simulation.fog.update();
    expect(redSoldier.hp).toBe(BALANCE.units.soldier.hp);

    // Worker walks to (30, 99), next to where the red soldier comes: one step every six ticks.
    // It goes around the soldier's path, so there are six steps.
    simulation.issueCommand({
      type: 'move', team: 'blue', unitId: worker.id, destination: [30, 99],
    });

    for (let i = 0; i < 31; i += 1) simulation.advance(FIXED_STEP_MS);
    expect(worker).toMatchObject({ x: 30, y: 99, moveTarget: null });

    // Worker is in cooldown and cannot retreat immediately
    // (the alert red soldier came forward to meet it, so retreat to another cell)
    const retreatRes = simulation.issueCommand({
      type: 'move', team: 'blue', unitId: worker.id, destination: [28, 98],
    });
    expect(retreatRes).toEqual({ accepted: false, reason: 'cooldown' });

    // Red soldier was available and attacked worker
    expect(worker.hp).toBe(10 - 4);
  });

  it('Scenario 003 — escudeiro reflete 80% arredondado para baixo de atacante adjacente', () => {
    // Atacante adjacente causa 5.
    // Escudeiro perde 5.
    // Atacante recebe 4.
    const simulation = new Simulation(1);
    const soldier = simulation.entities.spawnUnit('blue', 'soldier', 28, 99);
    const shieldbearer = simulation.entities.spawnUnit('red', 'shieldbearer', 29, 99); // adjacent dist 1
    simulation.fog.update();

    expect(shieldbearer.hp).toBe(35);
    expect(soldier.hp).toBe(BALANCE.units.soldier.hp);

    simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: soldier.id, targetId: shieldbearer.id,
    });

    expect(shieldbearer.hp).toBe(31); // 35 - 4
    expect(soldier.hp).toBe(BALANCE.units.soldier.hp - 3); // floor(4 * 0.8) = 3
  });

  it('Scenario 004 — arqueiro fora da adjacência ataca escudeiro sem receber reflexão', () => {
    // Arqueiro ataca escudeiro a distância >1.
    // Não recebe reflexão.
    const simulation = new Simulation(1);
    const archer = simulation.entities.spawnUnit('blue', 'archer', 27, 99);
    const shieldbearer = simulation.entities.spawnUnit('red', 'shieldbearer', 29, 99); // dist 2 > 1
    simulation.fog.update();

    expect(archer.hp).toBe(10);
    expect(shieldbearer.hp).toBe(35);

    simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: archer.id, targetId: shieldbearer.id,
    });

    expect(shieldbearer.hp).toBe(27); // 35 - 8
    expect(archer.hp).toBe(10);       // 0 reflection because distance > 1
  });

  it('Scenario 005 — batedor: invisível sem inimigo <= 5, detectável e atacável com inimigo <= 5', () => {
    const simulation = new Simulation(1);
    const scout = simulation.entities.spawnUnit('red', 'scout', 50, 50);
    simulation.fog.update();

    // Scout is outside detection distance of blue
    expect(simulation.fog.isEntityVisible('blue', scout)).toBe(false);

    // Blue soldier placed near scout (distance 2 <= 5)
    const soldier = simulation.entities.spawnUnit('blue', 'soldier', 48, 50);
    simulation.fog.update();
    expect(simulation.fog.isEntityVisible('blue', scout)).toBe(true);

    // Soldier can now attack scout
    expect(simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: soldier.id, targetId: scout.id,
    })).toEqual({ accepted: true });
    expect(scout.hp).toBe(4); // 8 - 4
  });

  it('reflexão não encadeia', () => {
    const simulation = new Simulation(1);
    const soldier = simulation.entities.spawnUnit('blue', 'soldier', 28, 99);
    const shieldbearer = simulation.entities.spawnUnit('red', 'shieldbearer', 29, 99);
    const soldierHpBefore = soldier.hp;
    simulation.fog.update();

    simulation.combat.drainEvents();
    simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: soldier.id, targetId: shieldbearer.id,
    });

    const newEvents = simulation.combat.drainEvents();
    expect(newEvents).toHaveLength(1);
    expect(newEvents[0]).toMatchObject({
      damage: 4,
      reflectedDamage: 3,
      targetCategory: 'unit',
      targetKind: 'shieldbearer',
      targetDied: false,
      targetHpAfter: shieldbearer.hp,
      attackerHpAfter: soldierHpBefore - 3,
      attackerDied: false,
    });
    // Shieldbearer did not take reflected damage from soldier
    expect(shieldbearer.hp).toBe(31);
  });

  it('ataque contra construções inimigas e destruição da base', () => {
    const simulation = new Simulation(1);
    const redBase = simulation.entities.get('red-base')!;
    expect(redBase.hp).toBe(150);

    // Red base footprint is [176, 100] to [179, 103]
    // Spawn blue soldier at [174, 100] (dist 2 from (176, 100))
    const soldier = simulation.entities.spawnUnit('blue', 'soldier', 174, 100);
    simulation.fog.update();

    // Soldier attacks red base
    expect(simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: soldier.id, targetId: redBase.id,
    })).toEqual({ accepted: true });

    expect(redBase.hp).toBe(146);

    // Reduce base HP to 5 and destroy it
    redBase.hp = 4;
    simulation.advance(BALANCE.units.soldier.cooldownSeconds * 1000);
    simulation.issueCommand({
      type: 'attack', team: 'blue', unitId: soldier.id, targetId: redBase.id,
    });

    expect(simulation.entities.get('red-base')).toBeUndefined();
    // Map structure cleared
    expect(simulation.map.cellAt(176, 100)?.structureTeam).toBeNull();
  });
});
