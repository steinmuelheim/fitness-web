import { Route, Routes } from 'react-router-dom';
import HomeScreen from '../ui/home/HomeScreen';
import WorkoutScreen from '../ui/workout/WorkoutScreen';
import QuickEntryScreen from '../ui/quick/QuickEntryScreen';
import WorkoutListScreen from '../ui/history/WorkoutListScreen';
import WorkoutDetailScreen from '../ui/history/WorkoutDetailScreen';
import ExerciseHistoryScreen from '../ui/exerciseHistory/ExerciseHistoryScreen';
import SettingsScreen from '../ui/settings/SettingsScreen';
import ExerciseManagerScreen from '../ui/settings/ExerciseManagerScreen';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeScreen />} />
      <Route path="/training" element={<WorkoutScreen />} />
      <Route path="/schnell" element={<QuickEntryScreen />} />
      <Route path="/schnell/:id" element={<QuickEntryScreen />} />
      <Route path="/trainings" element={<WorkoutListScreen />} />
      <Route path="/trainings/:id" element={<WorkoutDetailScreen />} />
      <Route path="/verlauf/:exerciseId" element={<ExerciseHistoryScreen />} />
      <Route path="/einstellungen" element={<SettingsScreen />} />
      <Route path="/uebungen" element={<ExerciseManagerScreen />} />
      <Route path="*" element={<HomeScreen />} />
    </Routes>
  );
}
