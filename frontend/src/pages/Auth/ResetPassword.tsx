import { useState } from 'react';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, CircularProgress, LinearProgress, Link, TextField, Typography } from '@mui/material';
import api from '../../services/api';
import { useAppDispatch } from '../../store/hooks';
import { showToast } from '../../redux/uiSlice';
import { passwordScore } from '../Login/Login';
import AuthShell from './AuthShell';

/** Opened from the emailed link: /reset-password?token=… */
export default function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const token = params.get('token') || '';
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
      await api.post('/auth/reset-password', { token, password });
      dispatch(showToast({ severity: 'success', message: 'Password updated. Sign in with your new password.' }));
      navigate('/login', { replace: true });
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Could not reset the password. Ask for a new link.');
    } finally {
      setSaving(false);
    }
  };

  if (!token) {
    return (
      <AuthShell title="Reset link incomplete" subtitle="Open the link from your email again, or ask for a new one.">
        <Button component={RouterLink} to="/forgot-password" variant="contained" fullWidth size="large">Ask for a new link</Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password" subtitle="The link works for 30 minutes and only once.">
      <Box component="form" onSubmit={submit}>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }} action={/expired|used|new one/i.test(error) ? <Button color="inherit" size="small" component={RouterLink} to="/forgot-password">New link</Button> : undefined}>
            {error}
          </Alert>
        )}
        <TextField label="New password" type="password" fullWidth required autoFocus margin="normal" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" inputProps={{ minLength: 8 }} />
        {password && <>
          <LinearProgress variant="determinate" value={score * 25} color={score < 3 ? 'warning' : 'success'} sx={{ mt: 0.5, mb: 0.5, height: 4, borderRadius: 2 }} />
          <Typography variant="caption" color="text.secondary">Use 8+ characters with a capital letter, a number and a symbol.</Typography>
        </>}
        <TextField label="Confirm new password" type="password" fullWidth required margin="normal" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
        <Button type="submit" variant="contained" fullWidth size="large" disabled={saving} sx={{ mt: 2.5, py: 1.4 }}>
          {saving ? <CircularProgress size={22} color="inherit" /> : 'Save new password'}
        </Button>
        <Typography variant="body2" textAlign="center" sx={{ mt: 2.5 }}>
          <Link component={RouterLink} to="/login" fontWeight={700}>Back to sign in</Link>
        </Typography>
      </Box>
    </AuthShell>
  );
}
