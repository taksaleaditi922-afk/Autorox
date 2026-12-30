// ---------------------------------------------------------------------------
// Outgoing email through the host's sendmail binary (no extra packages).
// Disabled unless MAIL_FROM is set; when disabled, send() reports that so
// callers can fall back (e.g. a password reset still reaches the admin).
// ---------------------------------------------------------------------------
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import env from '../config/env.js';

const clean = (value: string) => String(value || '').replace(/[\r\n]+/g, ' ').trim();

export const mailEnabled = () => Boolean(env.mail.from) && fs.existsSync(env.mail.sendmailPath);

export async function sendMail({ to, subject, text }: { to: string; subject: string; text: string }): Promise<{ sent: boolean; reason?: string }> {
  if (!mailEnabled()) return { sent: false, reason: 'MAIL_NOT_CONFIGURED' };
  const from = clean(env.mail.from);
  const message = [
    `From: ${clean(env.mail.fromName) ? `"${clean(env.mail.fromName).replace(/"/g, '')}" <${from}>` : from}`,
    `To: ${clean(to)}`,
    `Subject: ${clean(subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    text.replace(/\r?\n/g, '\r\n'),
    '',
  ].join('\r\n');

  return new Promise((resolve) => {
    let settled = false;
    const done = (result: { sent: boolean; reason?: string }) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };
    try {
      const child = spawn(env.mail.sendmailPath, ['-t', '-i', '-f', from], { stdio: ['pipe', 'ignore', 'pipe'] });
      let stderr = '';
      child.stderr.on('data', (chunk) => { stderr += String(chunk).slice(0, 500); });
      child.on('error', (err) => done({ sent: false, reason: err.message }));
      child.on('close', (code) => done(code === 0 ? { sent: true } : { sent: false, reason: stderr || `sendmail exited ${code}` }));
      setTimeout(() => { child.kill(); done({ sent: false, reason: 'sendmail timed out' }); }, 15000).unref();
      child.stdin.end(message);
    } catch (err: any) {
      done({ sent: false, reason: err?.message || 'sendmail failed' });
    }
  });
}
