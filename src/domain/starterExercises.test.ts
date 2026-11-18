import { describe, it, expect } from 'vitest';
import { nameUuid } from './uuid3';
import { starterExercises } from './starterExercises';
import { EPOCH, type MuscleGroup } from './model';

const expected: [MuscleGroup, string[]][] = [
  ['CHEST', ['Bankdrücken (Langhantel)', 'Schrägbankdrücken (Kurzhantel)', 'Schrägbank negativ', 'Fliegende',
    'Butterfly-Maschine', 'Dips', 'Liegestütze gerade', 'Liegestütze hoch', 'Liegestütze runter', 'Frontheben (Brust)']],
  ['SHOULDER', ['Schulterdrücken (Kurzhantel)', 'Seitheben', 'Frontheben', 'Backheben', 'Face Pulls']],
  ['TRICEPS', ['Trizepsdrücken am Kabel', 'Trizepsdrücken einhändig', 'Skull Crusher', 'Dips (Trizepsvariante)',
    'Überkopf-Trizepsstrecken']],
  ['BACK', ['Klimmzüge weit', 'Klimmzüge eng', 'Klimmzüge gerade', 'Latzug', 'Rudern (Langhantel)',
    'Rudern am Kabel eng', 'Rudern am Kabel weit', 'Kreuzheben']],
  ['BICEPS', ['Bizeps-Curl (Kurzhantel)', 'Langhantel-Curl', 'Hammer-Curl', 'Konzentrations-Curl']],
  ['NECK', ['Nackenheben (Shrugs)', 'Nackenstrecken an der Maschine', 'Reverse Fly']],
  ['LEGS', ['Kniebeuge', 'Beinpresse', 'Rumänisches Kreuzheben', 'Ausfallschritte', 'Beinstrecker', 'Beinbeuger']],
  ['CALVES', ['Wadenheben stehend', 'Wadenheben sitzend', 'Wadenheben an der Beinpresse']],
  ['ABS', ['Crunches', 'Beinheben hängend', 'Plank', 'Kabel-Crunch', 'Russian Twist']],
];

describe('starterExercises', () => {
  it('nameUuid_matchesJavaValues', () => {
    expect(nameUuid('Kniebeuge')).toBe('bd6914af-16b9-388b-8886-4b877e5123df');
    expect(nameUuid('Bankdrücken (Langhantel)')).toBe('41030951-7e10-32dd-8071-1d8601ee833c');
    expect(nameUuid('Liegestütze gerade')).toBe('836e52f9-329b-3b87-8b33-0e35656bb4b6');
  });

  it('containsAllListedExercises', () => {
    for (const [g, names] of expected) {
      expect(starterExercises.filter(e => e.group === g).map(e => e.name)).toEqual(names);
    }
    const flat = expected.flatMap(([g, names]) => names.map(name => ({ g, name })));
    expect(flat).toHaveLength(49);
    expect(starterExercises.map(e => ({ g: e.group, name: e.name }))).toEqual(flat);
  });

  it('liegestuetze_areRepsOnly', () => {
    const lie = ['Liegestütze gerade', 'Liegestütze hoch', 'Liegestütze runter'];
    for (const e of starterExercises) {
      expect(e.kind).toBe(lie.includes(e.name) ? 'REPS_ONLY' : 'WEIGHT_REPS');
      if (lie.includes(e.name)) expect(e.group).toBe('CHEST');
    }
  });

  it('idsAreUnique', () => {
    expect(new Set(starterExercises.map(e => e.id)).size).toBe(49);
  });

  it('namesAreUnique', () => {
    expect(new Set(starterExercises.map(e => e.name)).size).toBe(49);
  });

  it('idRule_equalsNameUuid', () => {
    for (const e of starterExercises) expect(e.id).toBe(nameUuid(e.name));
  });

  it('allSeedsUntouched', () => {
    for (const e of starterExercises) {
      expect(e.archived).toBe(false);
      expect(e.updatedAt).toBe(EPOCH);
    }
  });

  it('nameUuid_handlesUmlautsAsUtf8', () => {
    const id = nameUuid('Übung für Größe älter');
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(nameUuid('Übung für Größe älter')).toBe(id);
  });
});
