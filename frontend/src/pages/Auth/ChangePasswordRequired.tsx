import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Box, Button, CircularProgress, LinearProgress, TextField, Typography } from '@mui/material';
import api from '../../services/api';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { login, logout } from '../../redux/authSlice';
import { showToast } from '../../redux/uiSlice';
import { passwordScore } from '../Login/Login';
import AuthShell from './AuthShell';

/** Shown instead of the app when an admin gave this user a temporary password. */
export default function ChangePasswordRequired() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const user = useAppSelector((state) => state.auth.user);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const score = passwordScore(password);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) return setError('Use at least 8 characters.');
    if (password !== confirm) return setError('The two passwords do not match.');
    setSaving(true);
    try {
      await api.post('/auth/change-password', { email: user?.email, currentPassword: current, newPassword: password });
      // The change ends every session, so sign in again with the new password.
      const res = await dispatch(login({ email: user?.email || '', password }));
      dispatch(showToast({ severity: 'success', message: 'Password saved. Welcome!' }));
      navigate((res.payload as any)?.isPlatformAdmin ? '/platform' : '/', { replace: true });
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Could not change the password.');
    } finally {
      setSaving(false);
    }
  };

  const signOut = async () => {
    await dispatch(logout());
    navigate('/login', { replace: true });
  };

  return (
    <AuthShell title="Set your own password" subtitle={<>You signed in with a temporary password{user?.email ? <> for <b>{user.email}</b></> : null}. Choose a new one to continue.</>}>
      <Box component="form" onSubmit={submit}>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <TextField label="Temporary password" type="password" fullWidth required autoFocus margin="normal" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        <TextField label="New password" type="password" fullWidth required margin="normal" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" inputProps={{ minLength: 8 }} />
        {password && <>
          <LinearProgress variant="determinate" value={score * 25} color={score < 3 ? 'warning' : 'success'} sx={{ mt: 0.5, mb: 0.5, height: 4, borderRadius: 2 }} />
          <Typography variant="caption" color="text.secondary">Use 8+ characters with a capital letter, a number and a symbol.</Typography>
        </>}
        <TextField label="Confirm new password" type="password" fullWidth required margin="normal" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        <Button type="submit" variant="contained" fullWidth size="large" disabled={saving} sx={{ mt: 2.5, py: 1.4 }}>
          {saving ? <CircularProgress size={22} color="inherit" /> : 'Save and continue'}
        </Button>
        <Button fullWidth color="inherit" onClick={signOut} sx={{ mt: 1 }}>Sign out</Button>
      </Box>
    </AuthShell>
  );
}
