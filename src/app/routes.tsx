import type { RouteObject } from 'react-router'
import { DemoPage } from '../features/auth/DemoPage'
import { RequireAuth } from '../features/auth/RequireAuth'
import {
  ConfirmEmailLinkPage,
  ForgotPasswordPage,
  SetPasswordPage,
} from '../features/auth/PasswordPages'
import { SignInPage } from '../features/auth/SignInPage'
import { CardioPage } from '../features/cardio/CardioPage'
import { DashboardPage } from '../features/dashboard/DashboardPage'
import { CustomExerciseDetailPage } from '../features/exercises/CustomExerciseDetailPage'
import { CustomExerciseFormPage } from '../features/exercises/CustomExerciseFormPage'
import { ExerciseDetailPage } from '../features/exercises/ExerciseDetailPage'
import { ExercisesPage } from '../features/exercises/ExercisesPage'
import {
  ExerciseProgressPage,
  ExercisesProgressPage,
} from '../features/progress/ExerciseProgressPages'
import { MeasurementsPage } from '../features/progress/MeasurementsPage'
import { ProgressPage } from '../features/progress/ProgressPage'
import { WeightPage } from '../features/progress/WeightPage'
import { SettingsPage } from '../features/settings/SettingsPage'
import { AddExercisesPage } from '../features/workout-plans/AddExercisesPage'
import { PlanBuilderPage } from '../features/workout-plans/PlanBuilderPage'
import { ImportPlanPage } from '../features/workout-plans/ImportPlanPage'
import { PlanFormPage } from '../features/workout-plans/PlanFormPage'
import { PlansPage } from '../features/workout-plans/PlansPage'
import { StarterPlansPage } from '../features/workout-plans/StarterPlansPage'
import { AddToWorkoutPage } from '../features/workout-sessions/AddToWorkoutPage'
import { HistoryPage } from '../features/workout-sessions/HistoryPage'
import { SessionDetailPage } from '../features/workout-sessions/SessionDetailPage'
import { WorkoutPage } from '../features/workout-sessions/WorkoutPage'
import { AppShell } from './AppShell'
import { NotFoundPage } from './NotFoundPage'

export const routes: RouteObject[] = [
  { path: '/sign-in', element: <SignInPage /> },
  { path: '/demo', element: <DemoPage /> },
  { path: '/forgot-password', element: <ForgotPasswordPage /> },
  { path: '/auth/confirm', element: <ConfirmEmailLinkPage /> },
  {
    path: '/set-password',
    element: (
      <RequireAuth>
        <SetPasswordPage />
      </RequireAuth>
    ),
  },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'exercises', element: <ExercisesPage /> },
      { path: 'exercises/custom/new', element: <CustomExerciseFormPage /> },
      { path: 'exercises/custom/:id', element: <CustomExerciseDetailPage /> },
      { path: 'exercises/custom/:id/edit', element: <CustomExerciseFormPage /> },
      { path: 'exercises/:exerciseId', element: <ExerciseDetailPage /> },
      { path: 'plans', element: <PlansPage /> },
      { path: 'plans/new', element: <PlanFormPage /> },
      { path: 'plans/starters', element: <StarterPlansPage /> },
      { path: 'plans/import', element: <ImportPlanPage /> },
      { path: 'plans/:id', element: <PlanBuilderPage /> },
      { path: 'plans/:id/edit', element: <PlanFormPage /> },
      { path: 'plans/:id/add', element: <AddExercisesPage /> },
      { path: 'workout', element: <WorkoutPage /> },
      { path: 'workout/add', element: <AddToWorkoutPage /> },
      { path: 'workout/history', element: <HistoryPage /> },
      { path: 'workout/history/:id', element: <SessionDetailPage /> },
      { path: 'progress', element: <ProgressPage /> },
      { path: 'progress/weight', element: <WeightPage /> },
      { path: 'progress/measurements', element: <MeasurementsPage /> },
      { path: 'progress/exercises', element: <ExercisesProgressPage /> },
      { path: 'progress/exercises/:source/:id', element: <ExerciseProgressPage /> },
      { path: 'cardio', element: <CardioPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]
