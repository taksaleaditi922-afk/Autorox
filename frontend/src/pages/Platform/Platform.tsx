import { useParams, Navigate } from 'react-router-dom';
import PlatformWorkshops from './PlatformWorkshops';
import PlatformStaff from './PlatformStaff';
import PasswordRequests from './PasswordRequests';
import AuditLog from '../Audit/AuditLog';
import RequirePermission from '../../components/RequirePermission';

/** Platform console: /platform (workshops), /platform/staff, /platform/requests, /platform/audit. */
export default function Platform() {
  const { tab } = useParams();
  if (!tab) return <PlatformWorkshops />;
  if (tab === 'staff') return <PlatformStaff />;
  if (tab === 'requests') return <RequirePermission platform="platform.users.edit"><PasswordRequests /></RequirePermission>;
  if (tab === 'audit') return <RequirePermission platform="platform.audit.view"><AuditLog scope="platform" /></RequirePermission>;
  return <Navigate to="/platform" replace />;
}
