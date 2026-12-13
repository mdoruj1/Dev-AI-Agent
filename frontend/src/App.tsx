import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { AuthProvider, useAuth } from "./AuthContext";
import { AppShell } from "./components/AppShell";
import { ProjectLayout } from "./components/ProjectLayout";
import { LoginPage, RegisterPage } from "./pages/Auth";
import { DashboardPage } from "./pages/Dashboard";
import { NewProjectPage } from "./pages/NewProject";
import { AgentWorkspacePage } from "./pages/AgentWorkspace";
import { DevelopmentMonitorPage } from "./pages/DevelopmentMonitor";
import { CodeReviewPage } from "./pages/CodeReview";
import { TestingCenterPage } from "./pages/TestingCenter";
import { ProjectExplorerPage } from "./pages/ProjectExplorer";
import { FinalReportPage } from "./pages/FinalReport";
import { NotFoundPage } from "./pages/NotFound";

function RequireAuth() {
  const { loading, authRequired, user } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center gap-3 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading DevTeam AI…
      </div>
    );
  }
  if (authRequired && !user) return <Navigate to="/login" replace />;
  return <Outlet />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route element={<RequireAuth />}>
            <Route element={<AppShell />}>
              <Route index element={<DashboardPage />} />
              <Route path="projects/new" element={<NewProjectPage />} />
              <Route path="projects/:id" element={<ProjectLayout />}>
                <Route index element={<Navigate to="workspace" replace />} />
                <Route path="workspace" element={<AgentWorkspacePage />} />
                <Route path="monitor" element={<DevelopmentMonitorPage />} />
                <Route path="review" element={<CodeReviewPage />} />
                <Route path="testing" element={<TestingCenterPage />} />
                <Route path="files" element={<ProjectExplorerPage />} />
                <Route path="report" element={<FinalReportPage />} />
              </Route>
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}
