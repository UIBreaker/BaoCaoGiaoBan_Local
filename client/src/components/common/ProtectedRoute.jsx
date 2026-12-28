import React, { useContext } from 'react';
import { Navigate } from 'react-router-dom';
import { AuthContext } from '../../contexts/AuthContext';
import { FaSpinner } from 'react-icons/fa';
import {
  hasPermission,
  hasAnyAdminPanelAccess,
  getDefaultLandingRoute
} from '../../utils/permissions';

const ProtectedRoute = ({ children, adminOnly = false, allowAdminPanel = false, requiredPage = null, requiredAction = 'view' }) => {
  const { user, loading, isAdmin } = useContext(AuthContext);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <FaSpinner className="spinner text-primary text-4xl" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/" replace />;
  }

  if (adminOnly && !isAdmin) {
    return <Navigate to={getDefaultLandingRoute(user)} replace />;
  }

  if (allowAdminPanel && !isAdmin && !hasAnyAdminPanelAccess(user)) {
    return <Navigate to={getDefaultLandingRoute(user)} replace />;
  }

  if (requiredPage && !isAdmin && !hasPermission(user, requiredPage, requiredAction)) {
    const fallback = getDefaultLandingRoute(user);
    return <Navigate to={fallback === '/' ? '/profile' : fallback} replace />;
  }

  return children;
};

export default ProtectedRoute;
