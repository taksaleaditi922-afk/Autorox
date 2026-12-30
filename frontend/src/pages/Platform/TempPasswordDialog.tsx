import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Tooltip, Typography } from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { useState } from 'react';

/** Shows a temporary password once, so staff can pass it on by phone or in person. */
export default function TempPasswordDialog({ value, onClose }: { value: null | { email: string; password: string }; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (!value) return;
    await navigator.clipboard?.writeText(value.password).catch(() => {});
    setCopied(true);
  };
  return (
    <Dialog open={!!value} onClose={() => { setCopied(false); onClose(); }} fullWidth maxWidth="xs">
      <DialogTitle>Temporary password</DialogTitle>
      <DialogContent>
        <Typography color="text.secondary" sx={{ mb: 1.5 }}>
          Give this to <b>{value?.email}</b>. They must choose their own password when they sign in. It is shown only now.
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 1.5, borderRadius: 2, bgcolor: '#f0f5fb', border: '1px solid', borderColor: 'divider' }}>
          <Typography sx={{ fontFamily: 'monospace', fontSize: '1.1rem', fontWeight: 700, flex: 1, wordBreak: 'break-all' }}>{value?.password}</Typography>
          <Tooltip title={copied ? 'Copied' : 'Copy'}><IconButton onClick={copy}><ContentCopyIcon fontSize="small" /></IconButton></Tooltip>
        </Box>
        <Alert severity="info" sx={{ mt: 2 }}>Do not send it by email to the same address that asked for the reset unless you are sure it is them.</Alert>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button variant="contained" onClick={() => { setCopied(false); onClose(); }}>Done</Button>
      </DialogActions>
    </Dialog>
  );
}
