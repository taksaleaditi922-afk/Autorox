import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAppDispatch, useAppSelector } from '../store/hooks';
import {
  AppBar, Toolbar, Drawer, List, ListItem, ListItemButton, ListItemIcon,
  ListItemText, Box, IconButton, Typography, Avatar, Menu, MenuItem,
  Divider, useMediaQuery, Tooltip, Badge, Chip, Alert, Button,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import DashboardIcon from '@mui/icons-material/Dashboard';
import AssignmentIcon from '@mui/icons-material/Assignment';
import ReceiptIcon from '@mui/icons-material/Receipt';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import PeopleIcon from '@mui/icons-material/People';
import DirectionsCarIcon from '@mui/icons-material/DirectionsCar';
import SupportAgentIcon from '@mui/icons-material/SupportAgent';
import AssessmentIcon from '@mui/icons-material/Assessment';
import SettingsIcon from '@mui/icons-material/Settings';
import InventoryIcon from '@mui/icons-material/Inventory2';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import LogoutIcon from '@mui/icons-material/Logout';
import NotificationsIcon from '@mui/icons-material/Notifications';
import GroupIcon from '@mui/icons-material/Group';
import WorkspacePremiumIcon from '@mui/icons-material/WorkspacePremium';
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import PolicyIcon from '@mui/icons-material/Policy';
import BadgeIcon from '@mui/icons-material/Badge';
import LockResetIcon from '@mui/icons-material/LockReset';
import BuildRoundedIcon from '@mui/icons-material/BuildRounded';
import { logout, setTenant, setUser } from '../redux/authSlice';
import { usePermissions } from '../utils/permissions';
import { tokens } from '../styles/theme';
import api from '../services/api';
import { PRODUCT_NAME, initials } from '../brand';
import { showToast } from '../redux/uiSlice';
import LanguageSwitcher from '../components/LanguageSwitcher';
import useT from '../i18n/useT';

const drawerWidth = 252;

type NavItem = { labelKey?: string; label?: string; path: string; icon: any; sectionKey?: string; section?: string; perm?: string; badge?: 'bookings' | 'requests'; exact?: boolean };

// Workshop menu: each item shows only when the user's role allows it.
const NAV: NavItem[] = [
  { labelKey: 'nav.dashboard', path: '/', icon: DashboardIcon, sectionKey: 'section.overview', perm: 'dashboard.view' },
  { label: 'Online bookings', path: '/bookings', icon: EventAvailableIcon, sectionKey: 'section.operations', perm: 'bookings.view', badge: 'bookings' },
  { labelKey: 'nav.jobCards', path: '/jobcards', icon: AssignmentIcon, sectionKey: 'section.operations', perm: 'jobcards.view' },
  { labelKey: 'nav.estimates', path: '/estimates', icon: ReceiptIcon, sectionKey: 'section.operations', perm: 'estimates.view' },
  { labelKey: 'nav.sellProducts', path: '/counter-sale', icon: ShoppingCartIcon, sectionKey: 'section.operations', perm: 'sales.view' },
  { labelKey: 'nav.customers', path: '/customers', icon: PeopleIcon, sectionKey: 'section.directory', perm: 'customers.view' },
  { labelKey: 'nav.vehicles', path: '/vehicles', icon: DirectionsCarIcon, sectionKey: 'section.directory', perm: 'vehicles.view' },
  { labelKey: 'nav.advisors', path: '/advisors', icon: SupportAgentIcon, sectionKey: 'section.directory', perm: 'advisors.view' },
  { labelKey: 'nav.reports', path: '/reports', icon: AssessmentIcon, sectionKey: 'section.insights', perm: 'reports.view' },
  { labelKey: 'nav.inventory', path: '/inventory', icon: InventoryIcon, sectionKey: 'section.inventory', perm: 'inventory.view' },
  { labelKey: 'nav.partOrders', path: '/part-orders', icon: LocalShippingIcon, sectionKey: 'section.inventory', perm: 'partOrders.view' },
  { labelKey: 'nav.settings', path: '/settings', icon: SettingsIcon, sectionKey: 'section.system', perm: 'settings.view' },
  { labelKey: 'nav.team', path: '/team', icon: GroupIcon, sectionKey: 'section.system', perm: 'team.view', badge: 'requests' },
  { label: 'Audit log', path: '/audit', icon: PolicyIcon, sectionKey: 'section.system', perm: 'audit.view' },
  { labelKey: 'nav.plan', path: '/account', icon: WorkspacePremiumIcon, sectionKey: 'section.system', perm: 'billing.view' },
];

// Platform staff run the platform only: no workshop screens.
const PLATFORM_NAV: NavItem[] = [
  { label: 'Workshops', path: '/platform', icon: AdminPanelSettingsIcon, section: 'Platform', perm: 'platform.workshops.view', exact: true },
  { label: 'Password requests', path: '/platform/requests', icon: LockResetIcon, section: 'Platform', perm: 'platform.users.edit', badge: 'requests' },
  { label: 'Platform staff', path: '/platform/staff', icon: BadgeIcon, section: 'Governance', perm: 'platform.workshops.view' },
  { label: 'Audit log', path: '/platform/audit', icon: PolicyIcon, section: 'Governance', perm: 'platform.audit.view' },
];

function daysUntil(date?: string | null) {
  if (!date) return null;
  return Math.ceil((new Date(date).getTime() - Date.now()) / 86400000);
}

export default function Layout() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const t = useT();
  const user = useAppSelector((state) => state.auth.user);
  const tenant = useAppSelector((state) => state.auth.tenant);
  const isMobile = useMediaQuery('(max-width:900px)');
  const { can, canPlatform, isPlatform, platformRole } = usePermissions();
  const nav = isPlatform
    ? PLATFORM_NAV.filter((item) => !item.perm || canPlatform(item.perm))
    : NAV.filter((item) => !item.perm || can(item.perm));
  const sectionOf = (item: NavItem) => item.section || (item.sectionKey ? t(item.sectionKey) : '');
  const labelOf = (item: NavItem) => item.label || (item.labelKey ? t(item.labelKey) : '');
  const [badges, setBadges] = useState<{ bookings: number; requests: number }>({ bookings: 0, requests: 0 });

  // Keep the session fresh: plan / trial status, permissions and role can change on the server.
  useEffect(() => {
    api.get('/auth/me')
      .then((res) => {
        if (res.data?.tenant) {
          localStorage.setItem('tenant', JSON.stringify(res.data.tenant));
          dispatch(setTenant(res.data.tenant));
        }
        if (res.data?.user) dispatch(setUser(res.data.user));
      })
      .catch(() => { /* the API client handles expired sessions */ });
  }, [dispatch]);

  // Counters next to menu items: new online bookings, password reset requests.
  const canBookings = !isPlatform && can('bookings.view');
  const canTeam = !isPlatform && can('team.view');
  const canRequests = isPlatform && canPlatform('platform.users.edit');
  const refreshBadges = useCallback(() => {
    if (canBookings) api.get('/bookings/summary').then((res) => setBadges((b) => ({ ...b, bookings: res.data?.data?.upcomingNew || 0 }))).catch(() => {});
    if (canTeam) api.get('/users').then((res) => setBadges((b) => ({ ...b, requests: (res.data?.data || []).filter((u: any) => u.isActive && u.passwordResetRequestedAt).length }))).catch(() => {});
    if (canRequests) api.get('/platform/password-requests').then((res) => setBadges((b) => ({ ...b, requests: (res.data?.data || []).length }))).catch(() => {});
  }, [canBookings, canTeam, canRequests]);
  useEffect(() => {
    refreshBadges();
    const timer = window.setInterval(refreshBadges, 120000);
    window.addEventListener('badges:refresh', refreshBadges);
    return () => { window.clearInterval(timer); window.removeEventListener('badges:refresh', refreshBadges); };
  }, [refreshBadges]);

  const trialDays = tenant?.status === 'trialing' ? daysUntil(tenant?.trialEndsAt) : null;
  const [open, setOpen] = useState(!isMobile);
  const [anchorEl, setAnchorEl] = useState(null);
  const [notifEl, setNotifEl] = useState(null);
  const navigationGuardRef = useRef<(() => boolean) | null>(null);
  const skipLocationGuardRef = useRef(false);
  const blockedLocationRef = useRef<string | null>(null);
  const restoreLocationRef = useRef<string | null>(null);
  const previousLocationRef = useRef(`${location.pathname}${location.search}${location.hash}`);
  const previousHistoryIndexRef = useRef<number | null>(
    typeof window.history.state?.idx === 'number' ? window.history.state.idx : null,
  );

  const registerNavigationGuard = useCallback((guard: () => boolean) => {
    navigationGuardRef.current = guard;
    return () => {
      if (navigationGuardRef.current === guard) navigationGuardRef.current = null;
    };
  }, []);

  const navigateTo = (path: string) => {
    navigate(path);
  };

  useLayoutEffect(() => {
    const currentLocation = `${location.pathname}${location.search}${location.hash}`;
    if (currentLocation === previousLocationRef.current) {
      skipLocationGuardRef.current = false;
      blockedLocationRef.current = null;
      restoreLocationRef.current = null;
      return;
    }

    if (skipLocationGuardRef.current) {
      skipLocationGuardRef.current = false;
      previousLocationRef.current = currentLocation;
      previousHistoryIndexRef.current =
        typeof window.history.state?.idx === 'number' ? window.history.state.idx : null;
      return;
    }

    if (currentLocation === blockedLocationRef.current) {
      blockedLocationRef.current = null;
      return;
    }

    if (currentLocation === restoreLocationRef.current) {
      restoreLocationRef.current = null;
      previousHistoryIndexRef.current =
        typeof window.history.state?.idx === 'number' ? window.history.state.idx : null;
      return;
    }

    if (navigationGuardRef.current && !navigationGuardRef.current()) {
      const currentIndex = window.history.state?.idx;
      const previousIndex = previousHistoryIndexRef.current;
      const historyDelta = typeof currentIndex === 'number' && previousIndex !== null
        ? previousIndex - currentIndex
        : 0;
      blockedLocationRef.current = currentLocation;
      restoreLocationRef.current = previousLocationRef.current;
      if (historyDelta !== 0) window.history.go(historyDelta);
      else navigate(previousLocationRef.current, { replace: true });
      return;
    }

    previousLocationRef.current = currentLocation;
    previousHistoryIndexRef.current =
      typeof window.history.state?.idx === 'number' ? window.history.state.idx : null;
  }, [location.hash, location.pathname, location.search, navigate]);

  // The Inventory page renders its own rounded header (with its own menu
  // button), so hide the global app bar and let that page drive the drawer.
  const isInventory = location.pathname.startsWith('/inventory') || location.pathname.startsWith('/part-orders');

  const handleLogout = async () => {
    if (navigationGuardRef.current && !navigationGuardRef.current()) return;
    setAnchorEl(null);
    await dispatch(logout());
    dispatch(showToast({ severity: 'info', message: t('common.loggedOut') }));
    skipLocationGuardRef.current = true;
    navigate('/login');
  };

  const isActive = (item: NavItem) => {
    if (item.path === '/' || item.exact) return location.pathname === item.path;
    return location.pathname.startsWith(item.path);
  };

const drawerContent = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 2.25, height: 58, borderBottom: `1px solid ${tokens.line}` }}>
        <Box sx={{ width: 34, height: 34, borderRadius: 2.5, background: tokens.primaryGradient, display: 'grid', placeItems: 'center', color: '#fff', fontWeight: 800, fontSize: 13, flexShrink: 0, boxShadow: '0 6px 14px rgba(7,92,166,.25)' }}>
          {isPlatform ? <BuildRoundedIcon sx={{ fontSize: 18 }} /> : initials(tenant?.name)}
        </Box>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography noWrap title={isPlatform ? PRODUCT_NAME : tenant?.name} sx={{ fontFamily: 'Manrope, sans-serif', fontWeight: 800, color: tokens.ink, lineHeight: 1.15, fontSize: '0.98rem', letterSpacing: '-0.01em' }}>
            {isPlatform ? PRODUCT_NAME : tenant?.name || PRODUCT_NAME}
          </Typography>
          <Typography noWrap sx={{ fontSize: '0.7rem', color: 'text.secondary', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
            {isPlatform ? 'Platform console' : tenant?.name ? PRODUCT_NAME : t('app.tagline')}
          </Typography>
        </Box>
        {!isMobile && (
          <Tooltip title={t('action.collapseSidebar')}>
            <IconButton onClick={() => setOpen(false)} size="small" sx={{ color: 'text.secondary' }}>
              <ChevronLeftIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </Box>
      <List sx={{ px: 1.25, py: 1, flexGrow: 1, overflowY: 'auto' }}>
        {nav.map((item, idx) => {
          const Icon = item.icon;
          const active = isActive(item);
          const showSection = idx === 0 || sectionOf(nav[idx - 1]) !== sectionOf(item);
          const count = item.badge ? badges[item.badge] : 0;
          return (
            <Box key={item.path} sx={{ mb: 0.25 }}>
              {showSection && (
                <Typography sx={{ px: 1.5, pt: idx === 0 ? 0.75 : 1.75, pb: 0.6, color: '#8ea0b3', fontWeight: 700, fontSize: '0.66rem', letterSpacing: '0.1em', textTransform: 'uppercase', display: 'block' }}>
                  {sectionOf(item)}
                </Typography>
              )}
              <ListItem disablePadding>
                <ListItemButton
                  onClick={() => { navigateTo(item.path); if (isMobile) setOpen(false); }}
                  selected={active}
                  sx={{
                    borderRadius: '10px', py: 0.85, px: 1.5,
                    transition: 'background 0.15s ease',
                    '&:hover': { bgcolor: '#f2f7fd' },
                    ...(active && {
                      background: 'linear-gradient(90deg, #e6f1fd 0%, #f3f8fe 100%) !important',
                      boxShadow: `inset 3px 0 0 ${tokens.primary}`,
                      '& .MuiListItemIcon-root': { color: tokens.primary },
                      '& .MuiListItemText-primary': { fontWeight: 700, color: tokens.primaryDark },
                    }),
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 36, color: active ? tokens.primary : '#7d90a5' }}>
                    <Icon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText primary={labelOf(item)} primaryTypographyProps={{ fontSize: '0.9rem', fontWeight: 600, color: '#2b435c' }} />
                  {count > 0 && (
                    <Box component="span" sx={{ minWidth: 22, height: 20, px: 0.75, borderRadius: 999, bgcolor: item.badge === 'requests' ? tokens.accent : tokens.primary, color: '#fff', fontSize: '0.7rem', fontWeight: 800, display: 'grid', placeItems: 'center' }}>
                      {count > 99 ? '99+' : count}
                    </Box>
                  )}
                </ListItemButton>
              </ListItem>
            </Box>
          );
        })}
      </List>
      <Box sx={{ px: 2.25, py: 1.75, borderTop: `1px solid ${tokens.line}` }}>
        <Typography sx={{ fontSize: '0.72rem', color: '#8ea0b3', fontWeight: 600 }}>
          {PRODUCT_NAME} · {isPlatform ? `Platform ${platformRole}` : t('app.tagline')}
        </Typography>
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      {!isInventory && (
      <AppBar
        position="fixed"
        elevation={0}
        sx={{
          width: { sm: open ? `calc(100% - ${drawerWidth}px)` : '100%' },
          ml: { sm: open ? `${drawerWidth}px` : 0 },
          transition: 'all 0.2s',
        }}
      >
        <Toolbar sx={{ px: { xs: 2, sm: 3 }, minHeight: '58px !important' }}>
          <IconButton color="inherit" edge="start" onClick={() => setOpen(!open)} sx={{ mr: 1.5 }}>
            <MenuIcon fontSize="small" />
          </IconButton>
          <Typography sx={{ flexGrow: 1, fontFamily: 'Manrope, sans-serif', fontWeight: 800, fontSize: '1rem', display: { xs: 'none', sm: 'block' }, color: 'text.primary' }}>
            {isPlatform ? `${PRODUCT_NAME} platform` : t('app.title')}
          </Typography>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <Tooltip title={t('action.notifications')}>
              <IconButton color="inherit" onClick={(e) => setNotifEl(e.currentTarget)}>
                <Badge badgeContent={0} color="error" variant="dot">
                  <NotificationsIcon fontSize="small" sx={{ color: 'text.secondary' }} />
                </Badge>
              </IconButton>
            </Tooltip>
            <Menu anchorEl={notifEl} open={!!notifEl} onClose={() => setNotifEl(null)}>
              <MenuItem disabled>{t('action.noNotifications')}</MenuItem>
            </Menu>

            <Box sx={{ width: 1, height: 20, bgcolor: 'divider', mx: 1 }} />

            <LanguageSwitcher />

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mr: 0.5 }}>
              <Box sx={{ textAlign: 'right', display: { xs: 'none', sm: 'block' } }}>
                <Typography variant="body2" fontWeight={600} lineHeight={1.2} color="text.primary">
                  {user?.name || user?.email?.split('@')[0] || 'User'}
                </Typography>
                <Chip label={isPlatform ? `Platform ${platformRole}` : user?.role || 'User'} size="small" sx={{ height: 18, fontSize: '0.66rem', fontWeight: 700, bgcolor: tokens.primaryLight, color: tokens.primaryDark }} />
              </Box>
              <IconButton onClick={(e) => setAnchorEl(e.currentTarget)} sx={{ p: 0 }}>
                <Avatar sx={{ width: 36, height: 36, background: tokens.primaryGradient, fontSize: '0.85rem', fontWeight: 800 }}>
                  {(user?.name || user?.email || 'A').charAt(0).toUpperCase()}
                </Avatar>
              </IconButton>
            </Box>

            <Menu anchorEl={anchorEl} open={!!anchorEl} onClose={() => setAnchorEl(null)} PaperProps={{ sx: { minWidth: 200, mt: 1 } }}>
              <Box sx={{ px: 2, py: 1.5 }}>
                <Typography variant="body2" fontWeight={700}>{user?.name || 'User'}</Typography>
                <Typography variant="caption" color="text.secondary">{user?.email}</Typography>
                <Chip label={isPlatform ? `Platform ${platformRole}` : user?.role} size="small" color="primary" sx={{ mt: 0.5, height: 20, fontSize: '0.68rem' }} />
              </Box>
              <Divider />
              <MenuItem onClick={handleLogout}>
                <LogoutIcon fontSize="small" sx={{ mr: 1.5, color: 'error.main' }} /> {t('action.signOut')}
              </MenuItem>
            </Menu>
          </Box>
        </Toolbar>
      </AppBar>
      )}

      <Drawer
        variant={isMobile ? 'temporary' : 'persistent'}
        open={open}
        onClose={() => setOpen(false)}
        sx={{
          width: { sm: open ? drawerWidth : 0 },
          flexShrink: 0,
          '& .MuiDrawer-paper': { width: drawerWidth, boxSizing: 'border-box' },
        }}
      >
        {drawerContent}
      </Drawer>

      <Box
        component="main"
        sx={{
          flexGrow: 1,
          minWidth: location.pathname.startsWith('/part-orders') ? 0 : undefined,
          p: { xs: 2, sm: 3 },
          width: { sm: open ? `calc(100% - ${drawerWidth}px)` : '100%' },
          mt: isInventory ? 0 : '58px',
          minHeight: '100vh',
        }}
      >
        <Box
          className="fade-in-up"
          sx={{ maxWidth: isInventory ? 'none' : 1180, margin: '0 auto', width: '100%' }}
        >
          {tenant?.access === 'read_only' && (
            <Alert
              severity="warning"
              sx={{ mb: 2 }}
              action={can('billing.view') ? <Button color="inherit" size="small" onClick={() => navigate('/account')}>View plan</Button> : undefined}
            >
              Your {tenant.status === 'trialing' ? 'free trial' : 'subscription'} has ended. You can still view and print records; renew to make changes.
            </Alert>
          )}
          {tenant?.access === 'full' && trialDays != null && trialDays <= 5 && (
            <Alert
              severity="info"
              sx={{ mb: 2 }}
              action={can('billing.view') ? <Button color="inherit" size="small" onClick={() => navigate('/account')}>View plan</Button> : undefined}
            >
              {trialDays <= 0 ? 'Your free trial ends today.' : `${trialDays} day${trialDays === 1 ? '' : 's'} left in your free trial.`}
            </Alert>
          )}
          <Outlet context={{
            toggleDrawer: () => setOpen((o) => !o),
            registerNavigationGuard,
          }} />
        </Box>
      </Box>
    </Box>
  );
}
