import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import ProtectedRoute from './components/common/ProtectedRoute';
import ErrorBoundary from './components/common/ErrorBoundary';
import MedicalLoader from './components/common/MedicalLoader';
import ScrollToTopButton from './components/common/ScrollToTopButton';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const ReportPage = lazy(() => import('./pages/ReportPage'));
const OvertimePage = lazy(() => import('./pages/OvertimePage'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const PresentationPage = lazy(() => import('./pages/PresentationPage'));
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage'));
const ChangePasswordPage = lazy(() => import('./pages/auth/ChangePasswordPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));

const PageLoadingFallback = () => (
  <MedicalLoader
    fullScreen={true}
    dark={true}
    text="Đang nạp hệ thống giao ban..."
    subtext="SỞ Y TẾ THÀNH PHỐ ĐỒNG NAI • TTYT Khu Vực Bình Long"
  />
);

function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <Router>
          <Suspense fallback={<PageLoadingFallback />}>
            <Routes>
              {/* Public Auth Routes */}
              <Route path="/" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/change-password" element={<ChangePasswordPage />} />

              {/* Protected User Profile Route */}
              <Route
                path="/profile"
                element={
                  <ProtectedRoute>
                    <ProfilePage />
                  </ProtectedRoute>
                }
              />

              {/* Protected Department & Hospital Report */}
              <Route
                path="/report"
                element={
                  <ProtectedRoute>
                    <ReportPage />
                  </ProtectedRoute>
                }
              />

              {/* Protected Overtime / Trực Tăng Cường Route */}
              <Route
                path="/overtime"
                element={
                  <ProtectedRoute requiredPage="overtime" requiredAction="view">
                    <OvertimePage />
                  </ProtectedRoute>
                }
              />

              {/* Admin / Delegated Management Routes */}
              <Route
                path="/admin"
                element={
                  <ProtectedRoute allowAdminPanel={true}>
                    <AdminDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/presentation/:date"
                element={
                  <ProtectedRoute requiredPage="admin_presentation" requiredAction="view">
                    <PresentationPage />
                  </ProtectedRoute>
                }
              />

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
          <ScrollToTopButton />
        </Router>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
