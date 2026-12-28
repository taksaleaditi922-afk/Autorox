import { useEffect, useState } from 'react';
import {
  Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  FormControlLabel, FormLabel, Radio, RadioGroup, Stack, Typography,
} from '@mui/material';
import { formatCurrency } from '../../utils/format';
import { COUNTER_PAYMENT_METHODS, type CounterSalePayment } from '../../services/counterSaleApi';

/** Asked when a counter sale is completed: did the customer pay, and how. */
export default function CounterSalePaymentDialog({ open, payable, alreadyPaid, busy, onClose, onConfirm }: {
  open: boolean;
  payable: number;
  alreadyPaid: number;
  busy: boolean;
  onClose: () => void;
  onConfirm: (payment: CounterSalePayment) => void;
}) {
  const balance = Math.max(0, Math.round((payable - alreadyPaid) * 100) / 100);
  const [paidNow, setPaidNow] = useState(true);
  const [method, setMethod] = useState('Cash');

  useEffect(() => {
    if (open) { setPaidNow(true); setMethod('Cash'); }
  }, [open]);

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>Complete Sale</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1}>
          <Stack direction="row" justifyContent="space-between"><Typography color="text.secondary">Total</Typography><Typography fontWeight={700}>{formatCurrency(payable)}</Typography></Stack>
          {alreadyPaid > 0 && <Stack direction="row" justifyContent="space-between"><Typography color="text.secondary">Already paid</Typography><Typography>{formatCurrency(alreadyPaid)}</Typography></Stack>}
          <Stack direction="row" justifyContent="space-between"><Typography color="text.secondary">To collect</Typography><Typography variant="h6" fontWeight={800}>{formatCurrency(balance)}</Typography></Stack>
        </Stack>
        {balance > 0 && <>
          <Divider sx={{ my: 2 }} />
          <RadioGroup value={paidNow ? 'now' : 'later'} onChange={(e) => setPaidNow(e.target.value === 'now')}>
            <FormControlLabel value="now" control={<Radio size="small" />} label="Customer paid now" />
            <FormControlLabel value="later" control={<Radio size="small" />} label="Not paid yet (collect later)" />
          </RadioGroup>
          {paidNow && <>
            <FormLabel sx={{ display: 'block', mt: 1.5, mb: 0.5 }}>Payment method</FormLabel>
            <RadioGroup row value={method} onChange={(e) => setMethod(e.target.value)}>
              {COUNTER_PAYMENT_METHODS.map((m) => <FormControlLabel key={m} value={m} control={<Radio size="small" />} label={<Typography variant="body2">{m}</Typography>} />)}
            </RadioGroup>
          </>}
        </>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy} color="inherit">Back</Button>
        <Button variant="contained" disabled={busy} onClick={() => onConfirm({ paidInFull: balance > 0 ? paidNow : true, method })}>
          {busy ? <CircularProgress size={20} color="inherit" /> : 'Complete Sale'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
