import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Navigate, Route, BrowserRouter as Router, Routes } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { ThemeProvider } from "@/components/ThemeProvider";
import { isAdmin, useAuth } from "@/lib/auth";
import { AdminAccess } from "@/pages/AdminAccess";
import { CaseDetail } from "@/pages/CaseDetail";
import { Cases } from "@/pages/Cases";
import { Dashboard } from "@/pages/Dashboard";
import { Login } from "@/pages/Login";
import { MalwareAnalysis } from "@/pages/MalwareAnalysis";
import { NotFound } from "@/pages/ModulePlaceholder";
import { SettingsPage } from "@/pages/Settings";
import {
  DiskModule,
  MemoryModule,
  NetworkModule,
  ReportsLanding,
  YaraModule,
} from "@/pages/modules";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

function RequireAuth({ children }: { children: ReactNode }) {
  const token = useAuth((s) => s.accessToken);
  return token ? <>{children}</> : <Navigate to="/login" replace />;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const user = useAuth((s) => s.user);
  return isAdmin(user) ? <>{children}</> : <Navigate to="/" replace />;
}

export default function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <Router>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route
              element={
                <RequireAuth>
                  <AppShell />
                </RequireAuth>
              }
            >
              <Route index element={<Dashboard />} />
              <Route path="cases" element={<Cases />} />
              <Route path="cases/:id" element={<CaseDetail />} />
              <Route path="network" element={<NetworkModule />} />
              <Route path="memory" element={<MemoryModule />} />
              <Route path="disk" element={<DiskModule />} />
              <Route path="yara" element={<YaraModule />} />
              <Route path="malware" element={<MalwareAnalysis />} />
              <Route path="reports" element={<ReportsLanding />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route
                path="access"
                element={
                  <RequireAdmin>
                    <AdminAccess />
                  </RequireAdmin>
                }
              />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Router>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
