import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams, Link as RouterLink } from 'react-router-dom';
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, Grid, IconButton, Link, MenuItem, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import EditIcon from '@mui/icons-material/EditOutlined';
import PhoneIcon from '@mui/icons-material/Phone';
import PlaceIcon from '@mui/icons-material/PlaceOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import AssignmentIcon from '@mui/icons-material/Assignment';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import ReplayIcon from '@mui/icons-material/Replay';
import api from '../../services/api';
import Loader from '../../components/Loader';
import { useAppDispatch } from '../../store/hooks';
import { showToast } from '../../redux/uiSlice';
import { usePermissions } from '../../utils/permissions';
import { formatCurrency, formatDateTime } from '../../utils/format';
import { BookingStatusChip, formatSlot, fromLocalInput, slotHint, toLocalInput, vehicleLine } from './bookingUi';

const FUELS = ['Petrol', 'Diesel', 'CNG', 'Electric', 'Hybrid'];
const errorText = (err: any, fallback: string) => err?.response?.data?.error || fallback;

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5, minHeight: 32 }}>
          <Typography variant="h6">{title}</Typography>
          {action}
        </Box>
        {children}
      </CardContent>
    </Card>
  );
}

function Field({ label, value, mono }: { label: string; value?: React.ReactNode; mono?: boolean }) {
  return (
    <Box sx={{ mb: 1.25 }}>
      <Typography variant="caption" color="text.secondary" fontWeight={700} sx={{ textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '0.68rem' }}>{label}</Typography>
      <Typography sx={{ fontWeight: 600, fontFamily: mono ? 'monospace' : undefined, color: value ? 'text.primary' : 'text.disabled' }}>{value || 'Not given'}</Typography>
    </Box>
  );
}

/** One online booking: check the details, fix the vehicle, make the job card. */
export default function BookingDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { can } = usePermissions();
  const canEdit = can('bookings.edit');
  const canConvert = canEdit && can('jobcards.edit');
  const [booking, setBooking] = useState<any>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<null | 'customer' | 'vehicle' | 'time'>(null);
  const [form, setForm] = useState<any>({});
  const [notes, setNotes] = useState('');
  const [convertOpen, setConvertOpen] = useState(false);
  const [convert, setConvert] = useState<any>({});
  const [convertError, setConvertError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/bookings/${id}`);
      setBooking(res.data.data);
      setNotes(res.data.data.notes || '');
      setError('');
    } catch (err) {
      setError(errorText(err, 'Could not load this booking.'));
    }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const patch = async (changes: any, success: string) => {
    setBusy(true);
    try {
      const res = await api.patch(`/bookings/${id}`, changes);
      setBooking(res.data.data);
      setEdit(null);
      dispatch(showToast({ severity: 'success', message: success }));
      window.dispatchEvent(new Event('badges:refresh'));
    } catch (err) {
      dispatch(showToast({ severity: 'error', message: errorText(err, 'Could not save.') }));
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (kind: 'customer' | 'vehicle' | 'time') => {
    if (kind === 'customer') setForm({ ...booking.customer });
    if (kind === 'vehicle') setForm({ registrationNumber: '', make: '', model: '', fuelType: '', ...booking.vehicle, year: booking.vehicle?.year || '' });
    if (kind === 'time') setForm({ scheduledAt: toLocalInput(booking.scheduledAt) });
    setEdit(kind);
  };

  const saveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (edit === 'customer') patch({ customer: form }, 'Customer details saved');
    if (edit === 'vehicle') patch({ vehicle: { ...form, year: form.year || null } }, 'Vehicle details saved');
    if (edit === 'time') patch({ scheduledAt: fromLocalInput(form.scheduledAt) }, 'Appointment time saved');
  };

  const openConvert = () => {
    const v = booking.vehicle || {};
    setConvert({
      registrationNumber: v.registrationNumber || '',
      odometerReading: '',
      make: v.make || '',
      model: v.model || '',
      fuelType: FUELS.includes(v.fuelType) ? v.fuelType : '',
      year: v.year || '',
      customerName: booking.customer?.name || '',
      customerPhone: booking.customer?.phone || '',
    });
    setConvertError('');
    setConvertOpen(true);
  };

  const submitConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    setConvertError('');
    setBusy(true);
    try {
      const res = await api.post(`/bookings/${id}/job-card`, { ...convert, odometerReading: Number(convert.odometerReading), year: convert.year || undefined });
      dispatch(showToast({ severity: 'success', message: res.data.message || 'Job card created' }));
      window.dispatchEvent(new Event('badges:refresh'));
      navigate(`/jobcards/${res.data.data.jobCardId}`);
    } catch (err) {
      setConvertError(errorText(err, 'Could not create the job card.'));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <Alert severity="error" action={<Button color="inherit" component={RouterLink} to="/bookings">Back</Button>}>{error}</Alert>;
  if (!booking) return <Loader label="Loading booking…" />;

  const b = booking;
  const open = ['new', 'confirmed'].includes(b.status);
  const services = (b.items || []).filter((i: any) => i.kind !== 'membership');
  const mapLink = b.location?.lat != null && b.location?.lng != null ? `https://www.google.com/maps?q=${b.location.lat},${b.location.lng}` : '';
  const history = [...(b.history || [])].reverse();

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, mb: 3, flexWrap: 'wrap' }}>
        <IconButton aria-label="Back to bookings" onClick={() => navigate('/bookings')} sx={{ mt: 0.25, border: '1px solid', borderColor: 'divider', bgcolor: '#fff' }}>
          <ArrowBackIcon />
        </IconButton>
        <Box sx={{ flex: 1, minWidth: 220 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
            <Typography variant="h4">{b.sourceLabel} booking #{b.externalNumber}</Typography>
            <BookingStatusChip status={b.status} size="medium" />
          </Box>
          <Typography color="text.secondary" sx={{ mt: 0.5 }}>
            {b.customer?.name || 'Customer'} · {formatSlot(b.scheduledAt) || 'no time given'}{b.scheduledAt && open ? ` (${slotHint(b.scheduledAt)})` : ''}
            {b.externalStatus ? ` · on ${b.sourceLabel}: ${b.externalStatus}` : ''}
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {b.jobCard && (
            <Button variant="contained" startIcon={<AssignmentIcon />} component={RouterLink} to={`/jobcards/${b.jobCard.id}`}>
              Open job card {b.jobCard.number}
            </Button>
          )}
          {canEdit && b.status === 'new' && <Button variant="outlined" startIcon={<CheckIcon />} disabled={busy} onClick={() => patch({ status: 'confirmed' }, 'Booking confirmed')}>Confirm</Button>}
          {canEdit && open && <Button color="error" startIcon={<CloseIcon />} disabled={busy} onClick={() => patch({ status: 'cancelled' }, 'Booking cancelled')}>Cancel booking</Button>}
          {canEdit && b.status === 'cancelled' && <Button variant="outlined" startIcon={<ReplayIcon />} disabled={busy} onClick={() => patch({ status: 'new' }, 'Booking reopened')}>Reopen</Button>}
          {canConvert && open && <Button variant="contained" startIcon={<AssignmentIcon />} disabled={busy} onClick={openConvert}>Create job card</Button>}
        </Box>
      </Box>

      {b.status === 'converted' && b.externalStatus && ['cancelled', 'refunded', 'failed'].includes(b.externalStatus) && (
        <Alert severity="warning" sx={{ mb: 2 }}>This order was {b.externalStatus} on {b.sourceLabel} after the job card was made. Check with the customer.</Alert>
      )}
      {open && !b.vehicle?.registrationNumber && (
        <Alert severity="info" sx={{ mb: 2 }}>Add the registration number when the car arrives. It is needed for the job card.</Alert>
      )}

      <Grid container spacing={2}>
        <Grid item xs={12} md={4}>
          <Section title="Customer" action={canEdit && open && <Tooltip title="Edit customer"><IconButton size="small" onClick={() => openEdit('customer')}><EditIcon fontSize="small" /></IconButton></Tooltip>}>
            <Field label="Name" value={b.customer?.name} />
            <Field label="Phone" value={b.customer?.phone && (
              <Link href={`tel:${b.customer.phone}`} underline="hover" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}><PhoneIcon sx={{ fontSize: 16 }} />{b.customer.phone}</Link>
            )} />
            {b.customer?.email && <Field label="Email" value={b.customer.email} />}
            {(b.customer?.city || b.customer?.pincode) && <Field label="City" value={[b.customer.city, b.customer.state, b.customer.pincode].filter(Boolean).join(', ')} />}
          </Section>
        </Grid>
        <Grid item xs={12} md={4}>
          <Section title="Vehicle" action={canEdit && open && <Tooltip title="Edit vehicle"><IconButton size="small" onClick={() => openEdit('vehicle')}><EditIcon fontSize="small" /></IconButton></Tooltip>}>
            <Field label="Registration no." value={b.vehicle?.registrationNumber} mono />
            <Field label="Car" value={vehicleLine(b.vehicle)} />
            {b.vehicle?.year && <Field label="Year" value={b.vehicle.year} />}
            {b.staffEdited?.vehicle && <Chip size="small" label="Updated by staff" variant="outlined" />}
          </Section>
        </Grid>
        <Grid item xs={12} md={4}>
          <Section title="Appointment" action={canEdit && open && <Tooltip title="Change time"><IconButton size="small" onClick={() => openEdit('time')}><EditIcon fontSize="small" /></IconButton></Tooltip>}>
            <Field label="When" value={formatSlot(b.scheduledAt)} />
            <Field label="Mode" value={b.mode && <Chip size="small" label={b.mode} color={/pick/i.test(b.mode) ? 'secondary' : 'default'} />} />
            <Field label="Where" value={(b.location?.details || b.location?.address) && (
              <Box component="span" sx={{ display: 'inline-flex', gap: 0.5 }}>
                <PlaceIcon sx={{ fontSize: 18, color: 'text.secondary', mt: 0.25 }} />
                <span>{[b.location.details, b.location.address].filter(Boolean).join(', ')}</span>
              </Box>
            )} />
            {mapLink && <Button size="small" endIcon={<OpenInNewIcon />} href={mapLink} target="_blank" rel="noopener noreferrer">Open in Maps</Button>}
          </Section>
        </Grid>

        <Grid item xs={12} md={8}>
          <Section title="Services booked">
            <Table size="small">
              <TableHead>
                <TableRow><TableCell>Item</TableCell><TableCell align="right">Qty</TableCell><TableCell align="right">Amount</TableCell></TableRow>
              </TableHead>
              <TableBody>
                {(b.items || []).map((item: any, idx: number) => (
                  <TableRow key={idx}>
                    <TableCell>
                      <Typography fontWeight={600} fontSize="0.9rem">{item.name}</Typography>
                      <Box sx={{ display: 'flex', gap: 0.75, mt: 0.25, flexWrap: 'wrap' }}>
                        {item.category && <Typography variant="caption" color="text.secondary">{item.category}</Typography>}
                        {item.kind === 'membership' && <Chip size="small" label="Membership: not added to the job card" color="secondary" variant="outlined" />}
                      </Box>
                    </TableCell>
                    <TableCell align="right">{item.qty}</TableCell>
                    <TableCell align="right">{formatCurrency(item.total)}</TableCell>
                  </TableRow>
                ))}
                {b.totals?.discount > 0 && <TableRow><TableCell colSpan={2} align="right">Discount</TableCell><TableCell align="right">−{formatCurrency(b.totals.discount)}</TableCell></TableRow>}
                <TableRow>
                  <TableCell colSpan={2} align="right" sx={{ fontWeight: 800 }}>Order total</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 800 }}>{formatCurrency(b.totals?.total || 0)}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
            <Box sx={{ display: 'flex', gap: 1, mt: 1.5, flexWrap: 'wrap', alignItems: 'center' }}>
              <Chip size="small" label={b.payment?.paid ? 'Paid online' : b.payment?.title || 'Payment not recorded'} color={b.payment?.paid ? 'success' : 'default'} />
              {services.length === 0 && <Typography variant="caption" color="text.secondary">Only a membership was bought; add the work on the job card.</Typography>}
            </Box>
            {b.customerNote && <Alert severity="info" icon={false} sx={{ mt: 2 }}><b>Customer note:</b> {b.customerNote}</Alert>}
          </Section>
        </Grid>

        <Grid item xs={12} md={4}>
          <Section title="Staff notes">
            <TextField multiline minRows={3} fullWidth placeholder="Called the customer, confirmed pickup…" value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!canEdit} />
            {canEdit && notes !== (b.notes || '') && (
              <Button size="small" variant="contained" sx={{ mt: 1 }} disabled={busy} onClick={() => patch({ notes }, 'Notes saved')}>Save notes</Button>
            )}
            {b.externalUrl && (
              <Button size="small" endIcon={<OpenInNewIcon />} href={b.externalUrl} target="_blank" rel="noopener noreferrer" sx={{ mt: 1.5, display: 'flex' }}>
                View order on {b.sourceLabel}
              </Button>
            )}
          </Section>
        </Grid>

        <Grid item xs={12}>
          <Section title="History">
            {history.map((h: any, idx: number) => (
              <Box key={idx} sx={{ display: 'flex', gap: 1.5, pb: 1.5 }}>
                <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: idx === 0 ? 'primary.main' : '#c5d3e2', mt: 0.75, flexShrink: 0 }} />
                <Box>
                  <Typography fontWeight={600} fontSize="0.9rem">{h.action}{h.details ? <Typography component="span" color="text.secondary" fontSize="0.88rem"> · {h.details}</Typography> : null}</Typography>
                  <Typography variant="caption" color="text.secondary">{formatDateTime(h.at)}{h.by ? ` · ${h.by}` : ''}</Typography>
                </Box>
              </Box>
            ))}
          </Section>
        </Grid>
      </Grid>

      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="xs">
        <Box component="form" onSubmit={saveEdit}>
          <DialogTitle>{edit === 'customer' ? 'Customer details' : edit === 'vehicle' ? 'Vehicle details' : 'Appointment time'}</DialogTitle>
          <DialogContent>
            {edit === 'customer' && <>
              <TextField label="Name" fullWidth margin="dense" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <TextField label="Phone" fullWidth margin="dense" value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              <TextField label="Email" type="email" fullWidth margin="dense" value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              <TextField label="Address" fullWidth margin="dense" multiline value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </>}
            {edit === 'vehicle' && <>
              <TextField label="Registration number" fullWidth margin="dense" value={form.registrationNumber || ''} onChange={(e) => setForm({ ...form, registrationNumber: e.target.value.toUpperCase() })} placeholder="MH04AB1234" inputProps={{ style: { fontFamily: 'monospace' } }} />
              <Box sx={{ display: 'flex', gap: 1 }}>
                <TextField label="Make" fullWidth margin="dense" value={form.make || ''} onChange={(e) => setForm({ ...form, make: e.target.value })} />
                <TextField label="Model" fullWidth margin="dense" value={form.model || ''} onChange={(e) => setForm({ ...form, model: e.target.value })} />
              </Box>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <TextField select label="Fuel" fullWidth margin="dense" value={FUELS.includes(form.fuelType) ? form.fuelType : ''} onChange={(e) => setForm({ ...form, fuelType: e.target.value })}>
                  <MenuItem value="">Not set</MenuItem>
                  {FUELS.map((f) => <MenuItem key={f} value={f}>{f}</MenuItem>)}
                </TextField>
                <TextField label="Year" type="number" fullWidth margin="dense" value={form.year || ''} onChange={(e) => setForm({ ...form, year: e.target.value })} />
              </Box>
            </>}
            {edit === 'time' && (
              <TextField label="Date and time (India)" type="datetime-local" fullWidth margin="dense" InputLabelProps={{ shrink: true }} value={form.scheduledAt || ''} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} />
            )}
            {edit !== 'time' && <Typography variant="caption" color="text.secondary">Your changes are kept even if the website sends this order again.</Typography>}
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button color="inherit" onClick={() => setEdit(null)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={busy}>Save</Button>
          </DialogActions>
        </Box>
      </Dialog>

      <Dialog open={convertOpen} onClose={() => !busy && setConvertOpen(false)} fullWidth maxWidth="sm">
        <Box component="form" onSubmit={submitConvert}>
          <DialogTitle>Create job card</DialogTitle>
          <DialogContent>
            <Typography color="text.secondary" sx={{ mb: 1.5 }}>
              Check the car's details. The customer and vehicle are saved for next time, and the booked services become job card lines.
            </Typography>
            {convertError && <Alert severity="error" sx={{ mb: 1.5 }}>{convertError}</Alert>}
            <Grid container spacing={1.5}>
              <Grid item xs={12} sm={6}>
                <TextField label="Registration number" required fullWidth autoFocus={!convert.registrationNumber} value={convert.registrationNumber} onChange={(e) => setConvert({ ...convert, registrationNumber: e.target.value.toUpperCase() })} inputProps={{ style: { fontFamily: 'monospace' } }} />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField label="Odometer (km)" required type="number" fullWidth autoFocus={!!convert.registrationNumber} value={convert.odometerReading} onChange={(e) => setConvert({ ...convert, odometerReading: e.target.value })} inputProps={{ min: 0 }} />
              </Grid>
              <Grid item xs={6} sm={3}><TextField label="Make" fullWidth value={convert.make} onChange={(e) => setConvert({ ...convert, make: e.target.value })} /></Grid>
              <Grid item xs={6} sm={3}><TextField label="Model" fullWidth value={convert.model} onChange={(e) => setConvert({ ...convert, model: e.target.value })} /></Grid>
              <Grid item xs={6} sm={3}>
                <TextField select label="Fuel" fullWidth value={convert.fuelType} onChange={(e) => setConvert({ ...convert, fuelType: e.target.value })}>
                  <MenuItem value="">Not set</MenuItem>
                  {FUELS.map((f) => <MenuItem key={f} value={f}>{f}</MenuItem>)}
                </TextField>
              </Grid>
              <Grid item xs={6} sm={3}><TextField label="Year" type="number" fullWidth value={convert.year} onChange={(e) => setConvert({ ...convert, year: e.target.value })} helperText="Saves the vehicle" /></Grid>
              <Grid item xs={12}><Divider /></Grid>
              <Grid item xs={12} sm={6}><TextField label="Customer name" required fullWidth value={convert.customerName} onChange={(e) => setConvert({ ...convert, customerName: e.target.value })} /></Grid>
              <Grid item xs={12} sm={6}><TextField label="Customer phone" required fullWidth value={convert.customerPhone} onChange={(e) => setConvert({ ...convert, customerPhone: e.target.value })} /></Grid>
            </Grid>
            {services.length > 0 && (
              <Box sx={{ mt: 2 }}>
                <Typography variant="caption" color="text.secondary" fontWeight={700}>ADDED TO THE JOB CARD</Typography>
                <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mt: 0.5 }}>
                  {services.map((s: any, idx: number) => <Chip key={idx} size="small" label={`${s.name} · ${formatCurrency(s.total)}`} />)}
                </Box>
              </Box>
            )}
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button color="inherit" onClick={() => setConvertOpen(false)} disabled={busy}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={busy} startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <AssignmentIcon />}>Create job card</Button>
          </DialogActions>
        </Box>
      </Dialog>
    </Box>
  );
}
