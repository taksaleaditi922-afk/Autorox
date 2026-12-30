import { Suspense, lazy, useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import { setUnauthenticated, setUser } from '../redux/authSlice';
import { showToast } from '../redux/uiSlice';
import Layout from '../layouts/Layout';
import ProtectedRoute from './ProtectedRoute';
import RequirePermission from './RequirePermission';
import Toast from './Toast';
import ErrorBoundary from './ErrorBoundary';
import Loader from './Loader';

// Pages load on demand. Shipping every screen in the first bundle made the
// app — and the estimate workflow in particular — slow to become interactive.
const Login = lazy(() => import('../pages/Login/Login'));
const ForgotPassword = lazy(() => import('../pages/Auth/ForgotPassword'));
const ResetPassword = lazy(() => import('../pages/Auth/ResetPassword'));
const Bookings = lazy(() => import('../pages/Bookings/Bookings'));
const BookingDetails = lazy(() => import('../pages/Bookings/BookingDetails'));
const AuditLog = lazy(() => import('../pages/Audit/AuditLog'));
const Signup = lazy(() => import('../pages/Signup/Signup'));
const Team = lazy(() => import('../pages/Team/Team'));
const Account = lazy(() => import('../pages/Account/Account'));
const Platform = lazy(() => import('../pages/Platform/Platform'));
// Customer-facing approval page — opened from a link, so it must render without a session.
const PublicApproval = lazy(() => import('../pages/PublicApproval/PublicApproval'));
const Dashboard = lazy(() => import('../pages/Dashboard/Dashboard'));
const JobCards = lazy(() => import('../pages/JobCards/JobCards'));
const JobCardForm = lazy(() => import('../pages/JobCardForm/JobCardForm'));
const JobCardDetails = lazy(() => import('../pages/JobCardDetails/JobCardDetails'));
const Estimates = lazy(() => import('../pages/Estimates/Estimates'));
const EstimateWizard = lazy(() => import('../pages/EstimateWizard/EstimateWizard'));
const Customers = lazy(() => import('../pages/Customers/Customers'));
const Advisors = lazy(() => import('../pages/Advisors/Advisors'));
const Vehicles = lazy(() => import('../pages/Vehicles/Vehicles'));
const Reports = lazy(() => import('../pages/Reports/Reports'));
const Inventory = lazy(() => import('../pages/Inventory/Inventory'));
const PartOrders = lazy(() => import('../pages/PartOrders/PartOrders'));
const CreateBulkOrder = lazy(() => import('../pages/PartOrders/CreateBulkOrder'));
const AddPartPage = lazy(() => import('../pages/Inventory/AddPartPage'));
const Settings = lazy(() => import('../pages/Settings/Settings'));
const SellProducts = lazy(() => import('../pages/SellProducts/SellProducts'));
const CounterSaleWizard = lazy(() => import('../pages/CounterSale/CounterSaleWizard'));
const BillDetails = lazy(() => import('../pages/BillDetails/BillDetails'));

export default function App() {
  const dispatch = useAppDispatch();
  const isAuth = useAppSelector((state) => state.auth.isAuthenticated);
  const user = useAppSelector((state) => state.auth.user);
  const lang = useAppSelector((state) => state.language.lang);

  // The API client owns token refreshes. If refresh is impossible (for
  // example, an old access token remains but its cookie has expired), keep
  // Redux in sync with cleared storage so ProtectedRoute returns to login.
  useEffect(() => {
    const handleSessionExpired = (event: Event) => {
      dispatch(setUnauthenticated());
      const reason = (event as CustomEvent)?.detail?.reason;
      if (reason) dispatch(showToast({ severity: 'error', message: reason }));
    };
    window.addEventListener('auth:logout', handleSessionExpired);

    return () => window.removeEventListener('auth:logout', handleSessionExpired);
  }, [dispatch]);

  // The server says this user must replace a temporary password first.
  useEffect(() => {
    const handlePasswordChange = () => {
      if (user && !user.mustChangePassword) dispatch(setUser({ ...user, mustChangePassword: true }));
    };
    window.addEventListener('auth:password-change', handlePasswordChange);
    return () => window.removeEventListener('auth:password-change', handlePasswordChange);
  }, [dispatch, user]);

  const home = user?.isPlatformAdmin ? '/platform' : '/';
  const ws = (perm: string, element: JSX.Element) => <RequirePermission perm={perm}>{element}</RequirePermission>;

  // Reflect the selected language on <html> and flip direction for RTL locales.
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  return (
    <>
      <Toast />
      {/* A crash inside a page keeps the shell usable instead of blanking the app. */}
      <ErrorBoundary>
        <Suspense fallback={<Loader label="Loading…" />}>
          <Routes>
            <Route path="/login" element={isAuth ? <Navigate to={home} replace /> : <Login />} />
            <Route path="/signup" element={isAuth ? <Navigate to={home} replace /> : <Signup />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            {/* No ProtectedRoute: the token in the URL is the credential. */}
            <Route path="/approval/:token" element={<PublicApproval />} />
            <Route
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >
              <Route path="/" element={ws('dashboard.view', <Dashboard />)} />
              <Route path="/bookings" element={ws('bookings.view', <Bookings />)} />
              <Route path="/bookings/:id" element={ws('bookings.view', <BookingDetails />)} />
              <Route path="/jobcards" element={ws('jobcards.view', <JobCards />)} />
              <Route path="/jobcards/new" element={ws('jobcards.edit', <JobCardForm />)} />
              <Route path="/jobcards/:id" element={ws('jobcards.view', <JobCardDetails />)} />
              <Route path="/jobcards/:id/edit" element={ws('jobcards.edit', <JobCardForm />)} />
              <Route path="/estimates" element={ws('estimates.view', <Estimates />)} />
              <Route path="/estimates/new" element={ws('estimates.edit', <EstimateWizard />)} />
              <Route path="/estimates/:id" element={ws('estimates.view', <EstimateWizard />)} />
              <Route path="/estimates/:id/edit" element={ws('estimates.edit', <EstimateWizard />)} />
              <Route path="/customers" element={ws('customers.view', <Customers />)} />
              <Route path="/vehicles" element={ws('vehicles.view', <Vehicles />)} />
              <Route path="/advisors" element={ws('advisors.view', <Advisors />)} />
              <Route path="/reports" element={ws('reports.view', <Reports />)} />
              <Route path="/inventory/add" element={ws('inventory.stock|inventory.edit', <AddPartPage />)} />
              <Route path="/inventory" element={ws('inventory.view', <Inventory />)} />
              <Route path="/part-orders" element={ws('partOrders.view', <PartOrders />)} />
              <Route path="/part-orders/bulk/new" element={ws('partOrders.edit', <CreateBulkOrder />)} />
              <Route path="/part-orders/bulk/:id/edit" element={ws('partOrders.edit', <CreateBulkOrder />)} />
              <Route path="/settings" element={ws('settings.view', <Settings />)} />
              <Route path="/team" element={ws('team.view', <Team />)} />
              <Route path="/audit" element={ws('audit.view', <AuditLog scope="workshop" />)} />
              <Route path="/account" element={ws('billing.view', <Account />)} />
              <Route path="/platform" element={<RequirePermission platform="platform.workshops.view"><Platform /></RequirePermission>} />
              <Route path="/platform/:tab" element={<RequirePermission platform="platform.workshops.view"><Platform /></RequirePermission>} />
              <Route path="/counter-sale" element={ws('sales.view', <SellProducts />)} />
              <Route path="/counter-sale/new" element={ws('sales.edit', <CounterSaleWizard />)} />
              <Route path="/counter-sale/:id" element={ws('sales.view', <BillDetails />)} />
              <Route path="/counter-sale/:id/edit" element={ws('sales.edit', <CounterSaleWizard />)} />
              <Route path="/sell" element={<Navigate to="/counter-sale" replace />} />
              <Route path="/sell/:id" element={<Navigate to="/counter-sale" replace />} />
              <Route path="/sell/:id/edit" element={<Navigate to="/counter-sale" replace />} />
            </Route>
            <Route path="*" element={<Navigate to={home} replace />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </>
  );
}
