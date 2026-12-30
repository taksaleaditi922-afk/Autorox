import { lazy } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAppSelector } from '../store/hooks';

const ChangePasswordRequired = lazy(() => import('../pages/Auth/ChangePasswordRequired'));

export default function ProtectedRoute({ children }) {
  const isAuth = useAppSelector((state) => state.auth.isAuthenticated);
  const mustChange = useAppSelector((state) => state.auth.user?.mustChangePassword);
  const location = useLocation();
  if (!isAuth) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  // A temporary password from an admin must be replaced before anything else.
  if (mustChange) return <ChangePasswordRequired />;
  return children;
}
