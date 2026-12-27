import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './context/AppContext';
import { ToastProvider } from './components/ui';
import { AppShell } from './components/layout/AppShell';
import { MyWorkPage } from './pages/MyWorkPage';
import { SpaceWorkItemPage } from './pages/SpaceWorkItemPage';
import { InstanceDetailPage } from './pages/InstanceDetailPage';
import { AdminLayoutPage } from './pages/AdminLayoutPage';
import { NotificationsPage } from './pages/NotificationsPage';

function AppRoutes() {
  const { ready } = useApp();

  if (!ready) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-canvas text-sm text-ink-muted">
        正在初始化本地工作台与 IndexedDB…
      </div>
    );
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<MyWorkPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route
          path="/spaces/:spaceId/types/:typeId"
          element={<SpaceWorkItemPage />}
        />
        <Route path="/instances/:instanceId" element={<InstanceDetailPage />} />
        <Route path="/admin" element={<AdminLayoutPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AppProvider>
          <AppRoutes />
        </AppProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}

export default App;
