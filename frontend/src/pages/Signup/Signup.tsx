import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import {
  Box, Card, CardContent, TextField, Button, Typography, Alert, CircularProgress,
  Divider, Grid, InputAdornment, IconButton, Link,
} from '@mui/material';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import DirectionsCarIcon from '@mui/icons-material/DirectionsCar';
import { useAppDispatch, useAppSelector } from '../../store/hooks';
import { signup, clearError } from '../../redux/authSlice';
import { showToast } from '../../redux/uiSlice';
import { PRODUCT_NAME } from '../../brand';
import { useAuthOptions } from '../../services/authOptions';

/** Self-serve signup: creates the workshop, its owner account and starts the trial. */
export default function Signup() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const authOptions = useAuthOptions();
  const { loading, error } = useAppSelector((state) => state.auth);
  const [form, setForm] = useState({ workshopName: '', name: '', email: '', phone: '', city: '', password: '' });
  const [showPw, setShowPw] = useState(false);
  const [localError, setLocalError] = useState('');

  const set = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [field]: e.target.value }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError('');
    dispatch(clearError());
    if (form.password.length < 8) {
      setLocalError('Password must be at least 8 characters.');
      return;
    }
    const res = await dispatch(signup(form));
    if (signup.fulfilled.match(res)) {
      dispatch(showToast({ severity: 'success', message: 'Your workshop is ready. Your free trial has started.' }));
      navigate('/settings');
    }
  };

  const message = localError || error;

  return (
    <Box
      sx={{
        minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)', p: 2,
      }}
    >
      <Card sx={{ maxWidth: 520, width: '100%', borderRadius: 3, boxShadow: '0 20px 60px rgba(0,0,0,0.3)' }} className="fade-in-up">
        <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
          <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', mb: 3 }}>
            <Box sx={{
              width: 56, height: 56, borderRadius: 2.5, mb: 2,
              background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <DirectionsCarIcon sx={{ fontSize: 28, color: 'white' }} />
            </Box>
            <Typography variant="h5" fontWeight={800} color="primary.main">{PRODUCT_NAME}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>Workshop management for car service centres</Typography>
          </Box>
          <Divider sx={{ mb: 3 }} />
          {!authOptions ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}><CircularProgress size={28} /></Box>
          ) : !authOptions.signupEnabled ? (
            <Box textAlign="center">
              <Typography variant="h6" fontWeight={700} mb={1}>Accounts are created by {PRODUCT_NAME}</Typography>
              <Typography variant="body2" color="text.secondary" mb={3}>
                To get {PRODUCT_NAME} for your workshop, contact us
                {authOptions.supportEmail ? <> at <Link href={`mailto:${authOptions.supportEmail}`}>{authOptions.supportEmail}</Link></> : null}
                {' '}and we will set up your account and send you your login.
              </Typography>
              <Button component={RouterLink} to="/login" variant="contained" sx={{ borderRadius: 2 }}>Go to sign in</Button>
            </Box>
          ) : (<>
          <Typography variant="h6" fontWeight={700} mb={0.5}>Create your workshop account</Typography>
          <Typography variant="body2" color="text.secondary" mb={2.5}>
            Start a free trial. No card required. You can add your team after signing up.
          </Typography>

          {message && (
            <Alert severity="error" sx={{ mb: 2, borderRadius: 2 }} onClose={() => { setLocalError(''); dispatch(clearError()); }}>
              {message}
            </Alert>
          )}

          <Box component="form" onSubmit={handleSubmit}>
            <Grid container spacing={2}>
              <Grid item xs={12}>
                <TextField label="Workshop name" fullWidth required value={form.workshopName} onChange={set('workshopName')} autoComplete="organization" inputProps={{ maxLength: 120 }} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField label="Your name" fullWidth required value={form.name} onChange={set('name')} autoComplete="name" />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField label="Mobile number" fullWidth value={form.phone} onChange={set('phone')} autoComplete="tel" />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField label="Work email" type="email" fullWidth required value={form.email} onChange={set('email')} autoComplete="email" />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField label="City" fullWidth value={form.city} onChange={set('city')} autoComplete="address-level2" />
              </Grid>
              <Grid item xs={12}>
                <TextField
                  label="Password" type={showPw ? 'text' : 'password'} fullWidth required
                  value={form.password} onChange={set('password')} autoComplete="new-password"
                  helperText="At least 8 characters"
                  InputProps={{
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton onClick={() => setShowPw(!showPw)} edge="end" size="small" aria-label={showPw ? 'Hide password' : 'Show password'}>
                          {showPw ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                        </IconButton>
                      </InputAdornment>
                    ),
                  }}
                />
              </Grid>
            </Grid>
            <Button type="submit" fullWidth variant="contained" size="large" disabled={loading} sx={{ mt: 3, py: 1.4, borderRadius: 2 }}>
              {loading ? <CircularProgress size={22} color="inherit" /> : 'Start free trial'}
            </Button>
          </Box>

          <Typography variant="body2" color="text.secondary" textAlign="center" sx={{ mt: 2.5 }}>
            Already have an account?{' '}
            <Link component={RouterLink} to="/login" fontWeight={600}>Sign in</Link>
          </Typography>
          </>)}
        </CardContent>
      </Card>
    </Box>
  );
}
