import { useState } from 'react';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import { Alert, Box, Button, CircularProgress, InputAdornment, Link, TextField, Typography } from '@mui/material';
import EmailOutlinedIcon from '@mui/icons-material/EmailOutlined';
import MarkEmailReadOutlinedIcon from '@mui/icons-material/MarkEmailReadOutlined';
import api from '../../services/api';
import AuthShell from './AuthShell';

/** Ask for a reset link. The answer never says whether the email has an account. */
export default function ForgotPassword() {
  const location = useLocation();
  const [email, setEmail] = useState((location.state as any)?.email || '');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState('');
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSending(true);
    try {
      const res = await api.post('/auth/forgot-password', { email });
      setSent(res.data?.message || 'If that email has an account, we have sent a reset link.');
    } catch (err: any) {
      setError(err?.response?.data?.error || (err?.response ? 'Something went wrong. Try again.' : 'Cannot reach the server. Try again.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <AuthShell title="Forgot your password?" subtitle="Enter the email you sign in with. We will send you a link to choose a new password.">
      {sent ? (
        <Box>
          <Alert icon={<MarkEmailReadOutlinedIcon />} severity="success" sx={{ mb: 2 }}>{sent}</Alert>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            No email after a few minutes? Check spam, or ask your workshop admin. They can see your request
            on their Team page and give you a temporary password.
          </Typography>
          <Button component={RouterLink} to="/login" variant="contained" fullWidth size="large">Back to sign in</Button>
        </Box>
      ) : (
        <Box component="form" onSubmit={submit}>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <TextField
            label="Email" type="email" fullWidth required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email"
            InputProps={{ startAdornment: (<InputAdornment position="start"><EmailOutlinedIcon fontSize="small" color="action" /></InputAdornment>) }}
          />
          <Button type="submit" variant="contained" fullWidth size="large" disabled={sending} sx={{ mt: 3, py: 1.4 }}>
            {sending ? <CircularProgress size={22} color="inherit" /> : 'Send reset link'}
          </Button>
          <Typography variant="body2" textAlign="center" sx={{ mt: 2.5 }}>
            <Link component={RouterLink} to="/login" fontWeight={700}>Back to sign in</Link>
          </Typography>
        </Box>
      )}
    </AuthShell>
  );
}
