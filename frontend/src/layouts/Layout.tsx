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
import { logout, setTenant } from '../redux/authSlice';
import api from '../services/api';
import { PRODUCT_NAME, initials } from '../brand';
import { showToast } from '../redux/uiSlice';
import LanguageSwitcher from '../components/LanguageSwitcher';
import useT from '../i18n/useT';

const drawerWidth = 280;

const NAV = [
  { labelKey: 'nav.dashboard', path: '/', icon: DashboardIcon, sectionKey: 'section.overview' },
  { labelKey: 'nav.jobCards', path: '/jobcards', icon: AssignmentIcon, sectionKey: 'section.operations' },
  { labelKey: 'nav.estimates', path: '/estimates', icon: ReceiptIcon, sectionKey: 'section.operations' },
  { labelKey: 'nav.sellProducts', path: '/counter-sale', icon: ShoppingCartIcon, sectionKey: 'section.operations' },
  { labelKey: 'nav.customers', path: '/customers', icon: PeopleIcon, sectionKey: 'section.directory' },
  { labelKey: 'nav.vehicles', path: '/vehicles', icon: DirectionsCarIcon, sectionKey: 'section.directory' },
  { labelKey: 'nav.advisors', path: '/advisors', icon: SupportAgentIcon, sectionKey: 'section.directory' },
  { labelKey: 'nav.reports', path: '/reports', icon: AssessmentIcon, sectionKey: 'section.insights' },
  { labelKey: 'nav.inventory', path: '/inventory', icon: InventoryIcon, sectionKey: 'section.inventory' },
  { labelKey: 'nav.partOrders', path: '/part-orders', icon: LocalShippingIcon, sectionKey: 'section.inventory' },
  { labelKey: 'nav.settings', path: '/settings', icon: SettingsIcon, sectionKey: 'section.system' },
  { labelKey: 'nav.team', path: '/team', icon: GroupIcon, sectionKey: 'section.system', roles: ['Admin', 'Service Manager'] },
  { labelKey: 'nav.plan', path: '/account', icon: WorkspacePremiumIcon, sectionKey: 'section.system', roles: ['Admin'] },
  { labelKey: 'nav.platform', path: '/platform', icon: AdminPanelSettingsIcon, sectionKey: 'section.platform', platformOnly: true },
] as Array<{ labelKey: string; path: string; icon: any; sectionKey: string; roles?: string[]; platformOnly?: boolean }>;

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
  const nav = NAV.filter((item) =>
    (!item.roles || item.roles.includes(user?.role)) && (!item.platformOnly || user?.isPlatformAdmin));

  // Keep the workshop's plan / trial status fresh (it can change on the server).
  useEffect(() => {
    api.get('/auth/me')
      .then((res) => {
        if (res.data?.tenant) {
          localStorage.setItem('tenant', JSON.stringify(res.data.tenant));
          dispatch(setTenant(res.data.tenant));
        }
      })
      .catch(() => { /* the API client handles expired sessions */ });
  }, [dispatch]);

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

  const isActive = (path) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  };

const drawerContent = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', px: 3, py: 3, height: 'auto' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 3 }}>
          <Box
            sx={{
              width: 48, height: 48, borderRadius: 4,
              background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: 'white', fontWeight: 900, fontSize: 18,
              boxShadow: '0 4px 16px rgba(11,36,71,0.3)',
              '&:hover': { transform: 'scale(1.05)' },
            }}
          >
            {initials(tenant?.name)}
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h6" noWrap title={tenant?.name} sx={{ fontWeight: 800, color: 'primary.main', lineHeight: 1.2, letterSpacing: '-0.02em', maxWidth: 170 }}>
              {tenant?.name || PRODUCT_NAME}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.65rem', letterSpacing: '0.05em', textTransform: 'uppercase', marginTop: 0.5 }}>
              {tenant?.name ? PRODUCT_NAME : t('app.tagline')}
            </Typography>
          </Box>
        </Box>
        {!isMobile && (
          <Tooltip title={t('action.collapseSidebar')}>
            <IconButton onClick={() => setOpen(false)} size="small" sx={{ color: 'text.secondary' }}>
              <ChevronLeftIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </Box>
      <Divider sx={{ my: 1 }} />
      <List sx={{ px: 1.5, py: 1, flexGrow: 1, overflowY: 'auto' }}>
        {nav.map((item, idx) => {
          const Icon = item.icon;
          const active = isActive(item.path);
          const showSection = idx === 0 || nav[idx - 1].sectionKey !== item.sectionKey;
          return (
            <Box key={item.path} sx={{ marginBottom: 0.25 }}>
              {showSection && (
                <Typography variant="caption" sx={{ px: 1.5, pt: 1.5, pb: 0.5, color: 'text.muted', fontWeight: 600, fontSize: '0.6rem', letterSpacing: '0.1em', textTransform: 'uppercase', display: 'block' }}>
                  {t(item.sectionKey)}
                </Typography>
              )}
              <ListItem disablePadding sx={{ borderRadius: 2 }}>
                <ListItemButton
                  onClick={() => navigateTo(item.path)}
                  selected={active}
                  sx={{
                    borderRadius: 2, py: 0.7, px: 1.5,
                    transition: 'all 0.15s ease',
                    ...(active && {
                      bgcolor: 'rgba(15,23,42,0.08)',
                      '& .MuiListItemIcon-root': { color: 'primary.main' },
                      '& .MuiListItemText-primary': { fontWeight: 600, color: 'primary.main' },
                    }),
                    '&:hover': { bgcolor: 'rgba(15,23,42,0.04)' },
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 38, color: active ? 'primary.main' : 'text.secondary' }}>
                    <Icon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText primary={t(item.labelKey)} primaryTypographyProps={{ fontSize: '0.82rem' }} />
                </ListItemButton>
              </ListItem>
            </Box>
          );
        })}
      </List>
      <Divider />
      <Box sx={{ px: 2, py: 2 }}>
        <Typography variant="caption" color="text.muted" sx={{ fontSize: '0.6rem', letterSpacing: '0.05em' }}>
          {PRODUCT_NAME} · {t('app.tagline')}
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
        <Toolbar sx={{ px: { xs: 2, sm: 3 }, minHeight: '64px !important' }}>
          <IconButton color="inherit" edge="start" onClick={() => setOpen(!open)} sx={{ mr: 1.5 }}>
            <MenuIcon fontSize="small" />
          </IconButton>
          <Typography variant="h6" sx={{ flexGrow: 1, fontWeight: 600, fontSize: '0.9375rem', display: { xs: 'none', sm: 'block' }, color: 'text.primary' }}>
            {t('app.title')}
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
                <Chip label={user?.role || 'User'} size="small" sx={{ height: 18, fontSize: '0.625rem', fontWeight: 600, bgcolor: 'grey.100', color: 'text.secondary' }} />
              </Box>
              <IconButton onClick={(e) => setAnchorEl(e.currentTarget)} sx={{ p: 0 }}>
                <Avatar sx={{ width: 36, height: 36, background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)', fontSize: '0.8rem', fontWeight: 700 }}>
                  {(user?.name || user?.email || 'A').charAt(0).toUpperCase()}
                </Avatar>
              </IconButton>
            </Box>

            <Menu anchorEl={anchorEl} open={!!anchorEl} onClose={() => setAnchorEl(null)} PaperProps={{ sx: { minWidth: 200, mt: 1 } }}>
              <Box sx={{ px: 2, py: 1.5 }}>
                <Typography variant="body2" fontWeight={700}>{user?.name || 'User'}</Typography>
                <Typography variant="caption" color="text.secondary">{user?.email}</Typography>
                <Chip label={user?.role} size="small" color="primary" sx={{ mt: 0.5, height: 20, fontSize: '0.65rem' }} />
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
          mt: isInventory ? 0 : 8,
          bgcolor: 'background.default',
          minHeight: '100vh',
        }}
      >
        <Box
          className="fade-in-up"
          sx={{ maxWidth: isInventory ? 'none' : 1040, margin: '0 auto', width: '100%' }}
        >
          {tenant?.access === 'read_only' && (
            <Alert
              severity="warning"
              sx={{ mb: 2 }}
              action={user?.role === 'Admin' ? <Button color="inherit" size="small" onClick={() => navigate('/account')}>View plan</Button> : undefined}
            >
              Your {tenant.status === 'trialing' ? 'free trial' : 'subscription'} has ended. You can still view and print records; renew to make changes.
            </Alert>
          )}
          {tenant?.access === 'full' && trialDays != null && trialDays <= 5 && (
            <Alert
              severity="info"
              sx={{ mb: 2 }}
              action={user?.role === 'Admin' ? <Button color="inherit" size="small" onClick={() => navigate('/account')}>View plan</Button> : undefined}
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
