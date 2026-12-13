import { type ComponentType, Suspense, lazy } from "react";
import { createBrowserRouter } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { RedirectIfAuthed, RequireAuth } from "@/components/layout/RouteGuards";
import { ErrorPage } from "@/pages/ErrorPage";
import { NotFoundPage } from "@/pages/NotFoundPage";

/** Route-level code splitting: each page (and the 3D code it pulls in) is its own chunk. */
function page<T extends Record<string, unknown>>(load: () => Promise<T>, name: keyof T, props: object = {}) {
  const C = lazy(async () => ({ default: (await load())[name] as ComponentType<object> }));
  return (
    <Suspense fallback={<div className="h-full" aria-busy="true" />}>
      <C {...props} />
    </Suspense>
  );
}

export const routes = [
  {
    errorElement: <ErrorPage />,
    children: [
      { path: "/", element: page(() => import("@/pages/landing/LandingPage"), "default") },
      {
        element: <RedirectIfAuthed />,
        children: [
          { path: "/login", element: page(() => import("@/pages/auth/LoginPage"), "LoginPage") },
          { path: "/signup", element: page(() => import("@/pages/auth/SignupPage"), "SignupPage") },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            path: "/app",
            element: <AppShell />,
            errorElement: <ErrorPage />,
            children: [
              { index: true, element: page(() => import("@/pages/app/OverviewPage"), "OverviewPage") },
              { path: "evaluations", element: page(() => import("@/pages/app/evaluations/EvaluationsPage"), "EvaluationsPage") },
              { path: "evaluations/new", element: page(() => import("@/pages/app/evaluations/NewEvaluationPage"), "NewEvaluationPage") },
              { path: "runs/:runId", element: page(() => import("@/pages/app/evaluations/RunPage"), "RunPage") },
              { path: "reliability", element: page(() => import("@/pages/app/reliability/ReliabilityPage"), "ReliabilityPage") },
              { path: "security", element: page(() => import("@/pages/app/security/SecurityPage"), "SecurityPage") },
              { path: "security/runs/:runId", element: page(() => import("@/pages/app/security/SecurityRunPage"), "SecurityRunPage") },
              { path: "comparison", element: page(() => import("@/pages/app/comparison/ComparisonListPage"), "ComparisonListPage") },
              { path: "comparison/new", element: page(() => import("@/pages/app/comparison/NewComparisonPage"), "NewComparisonPage") },
              { path: "comparison/:expId", element: page(() => import("@/pages/app/comparison/ComparisonPage"), "ComparisonPage") },
              { path: "adaptive", element: page(() => import("@/pages/app/adaptive/AdaptiveListPage"), "AdaptiveListPage") },
              { path: "adaptive/:studyId", element: page(() => import("@/pages/app/adaptive/AdaptivePage"), "AdaptivePage") },
              { path: "reports", element: page(() => import("@/pages/app/reports/ReportsPage"), "ReportsPage") },
              { path: "history", element: page(() => import("@/pages/app/history/HistoryPage"), "HistoryPage") },
              { path: "datasets/:datasetId/edit", element: page(() => import("@/pages/app/datasets/DatasetEditPage"), "DatasetEditPage") },
              { path: "settings", element: page(() => import("@/pages/app/SettingsPage"), "SettingsPage") },
              { path: "*", element: <NotFoundPage inApp /> },
            ],
          },
        ],
      },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
