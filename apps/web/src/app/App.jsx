import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { onApiError } from '../shared/api/client';
import { ME_KEY } from '../shared/hooks/useAuth';
import { useToast } from '../shared/ui/toast';
import { AppLayout, RequireAdmin } from './layout/AppLayout';
import { NetworkBanner } from './layout/NetworkBanner';
import { LoginPage } from '../features/auth/LoginPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { VesselsPage } from '../features/vessels/pages/VesselsPage';
import { VesselFormPage } from '../features/vessels/pages/VesselFormPage';
import { VesselDetailsPage } from '../features/vessels/pages/VesselDetailsPage';
import { AlertsPage } from '../features/alerts/AlertsPage';
import { AlertRulesPage } from '../features/alert-rules/AlertRulesPage';
import { QualityRulesPage } from '../features/quality-rules/QualityRulesPage';
import { UsersPage } from '../features/users/UsersPage';
import { EmailHistoryPage } from '../features/email-history/EmailHistoryPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { TestDataPage } from '../features/test-data/TestDataPage';

/** 401 → sign in again (keeping the page to return to); 403 / 429 → a plain toast. */
function GlobalApiErrorHandler() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const showToast = useToast();
  useEffect(
    () =>
      onApiError((error) => {
        if (error.status === 401 && window.location.pathname !== '/login') {
          queryClient.setQueryData(ME_KEY, null);
          showToast('Session expired · please sign in again', 'info');
          navigate(`/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`, {
            replace: true,
          });
        }
        if (error.status === 403) showToast(error.message || "You don't have permission to do that", 'error');
        if (error.status === 429)
          showToast(error.message || 'Too many requests — please wait a moment and try again.', 'error');
      }),
    [navigate, queryClient, showToast],
  );
  return null;
}

export function App() {
  return (
    <BrowserRouter>
      <GlobalApiErrorHandler />
      <NetworkBanner />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="vessels" element={<VesselsPage />} />
          <Route path="vessels/new" element={<VesselFormPage />} />
          <Route path="vessels/:id/edit" element={<VesselFormPage />} />
          <Route path="vessels/:id/:tab?" element={<VesselDetailsPage />} />
          <Route path="alerts" element={<AlertsPage />} />
          <Route path="alert-rules" element={<AlertRulesPage />} />
          <Route
            path="admin/quality-rules"
            element={
              <RequireAdmin>
                <QualityRulesPage />
              </RequireAdmin>
            }
          />
          <Route
            path="admin/users"
            element={
              <RequireAdmin>
                <UsersPage />
              </RequireAdmin>
            }
          />
          <Route
            path="admin/email-history"
            element={
              <RequireAdmin>
                <EmailHistoryPage />
              </RequireAdmin>
            }
          />
          <Route
            path="admin/settings"
            element={
              <RequireAdmin>
                <SettingsPage />
              </RequireAdmin>
            }
          />
          <Route
            path="admin/test-data"
            element={
              <RequireAdmin>
                <TestDataPage />
              </RequireAdmin>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
