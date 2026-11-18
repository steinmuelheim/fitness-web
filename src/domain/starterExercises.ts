import { EPOCH, type Exercise, type ExerciseKind, type MuscleGroup } from './model';
import { nameUuid } from './uuid3';

const ex = (group: MuscleGroup, name: string, kind: ExerciseKind = 'WEIGHT_REPS'): Exercise => ({
  id: nameUuid(name), name, group, kind, archived: false, updatedAt: EPOCH,
});
const group = (g: MuscleGroup, ...names: string[]): Exercise[] => names.map(n => ex(g, n));
const repsOnly = (g: MuscleGroup, ...names: string[]): Exercise[] => names.map(n => ex(g, n, 'REPS_ONLY'));

export const starterExercises: Exercise[] = [
  ...group('CHEST', 'Bankdrücken (Langhantel)', 'Schrägbankdrücken (Kurzhantel)', 'Schrägbank negativ', 'Fliegende',
    'Butterfly-Maschine', 'Dips'),
  ...repsOnly('CHEST', 'Liegestütze gerade', 'Liegestütze hoch', 'Liegestütze runter'),
  ...group('CHEST', 'Frontheben (Brust)'),
  ...group('SHOULDER', 'Schulterdrücken (Kurzhantel)', 'Seitheben', 'Frontheben', 'Backheben', 'Face Pulls'),
  ...group('TRICEPS', 'Trizepsdrücken am Kabel', 'Trizepsdrücken einhändig', 'Skull Crusher', 'Dips (Trizepsvariante)',
    'Überkopf-Trizepsstrecken'),
  ...group('BACK', 'Klimmzüge weit', 'Klimmzüge eng', 'Klimmzüge gerade', 'Latzug', 'Rudern (Langhantel)',
    'Rudern am Kabel eng', 'Rudern am Kabel weit', 'Kreuzheben'),
  ...group('BICEPS', 'Bizeps-Curl (Kurzhantel)', 'Langhantel-Curl', 'Hammer-Curl', 'Konzentrations-Curl'),
  ...group('NECK', 'Nackenheben (Shrugs)', 'Nackenstrecken an der Maschine', 'Reverse Fly'),
  ...group('LEGS', 'Kniebeuge', 'Beinpresse', 'Rumänisches Kreuzheben', 'Ausfallschritte', 'Beinstrecker', 'Beinbeuger'),
  ...group('CALVES', 'Wadenheben stehend', 'Wadenheben sitzend', 'Wadenheben an der Beinpresse'),
  ...group('ABS', 'Crunches', 'Beinheben hängend', 'Plank', 'Kabel-Crunch', 'Russian Twist'),
];
