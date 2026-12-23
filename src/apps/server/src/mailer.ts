import nodemailer, { Transporter } from 'nodemailer';
import { config } from './config.js';
import { logger } from './logger.js';

let transport: Transporter | null | undefined;

/** One lazily created SMTP transport; null when SMTP_URL is not configured. */
function getTransport(): Transporter | null {
  if (transport === undefined) transport = config.SMTP_URL ? nodemailer.createTransport(config.SMTP_URL) : null;
  return transport;
}

export interface Mail { to: string; subject: string; text: string }

/**
 * Send an email. Never throws: callers (password reset) must not reveal whether an address exists, so a delivery
 * failure is logged and swallowed. Without SMTP configured the message is only logged outside production.
 */
export async function sendMail(mail: Mail): Promise<boolean> {
  const t = getTransport();
  if (!t) {
    if (config.NODE_ENV !== 'production') logger.info({ to: mail.to, subject: mail.subject, text: mail.text }, 'mail (SMTP not configured, not sent)');
    else logger.error({ subject: mail.subject }, 'mail not sent: SMTP_URL is not configured');
    return false;
  }
  try {
    await t.sendMail({ from: config.MAIL_FROM, ...mail });
    return true;
  } catch (err) {
    logger.error({ err, subject: mail.subject }, 'mail delivery failed');
    return false;
  }
}
