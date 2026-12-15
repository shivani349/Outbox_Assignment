import nodemailer from 'nodemailer';
import { decryptSecret } from '../../utils/encryption';
import { logger } from '../../utils/logger';

export interface SmtpSenderConfig {
  id: string;
  email: string;
  name?: string | null;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPassEncrypted: string;
}

export interface SendEmailInput {
  sender: SmtpSenderConfig;
  recipient: string;
  subject: string;
  body: string;
}

export interface SendEmailResult {
  messageId: string;
  previewUrl: string | null;
}

export async function sendEmail({
  sender,
  recipient,
  subject,
  body,
}: SendEmailInput): Promise<SendEmailResult> {
  const smtpPass = decryptSecret(sender.smtpPassEncrypted);

  const transporter = nodemailer.createTransport({
    host: sender.smtpHost,
    port: sender.smtpPort,
    secure: sender.smtpPort === 465,
    auth: {
      user: sender.smtpUser,
      pass: smtpPass,
    },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });

  const fromAddress = sender.name ? `"${sender.name}" <${sender.email}>` : sender.email;

  const info = await transporter.sendMail({
    from: fromAddress,
    to: recipient,
    subject,
    text: body.replace(/<[^>]*>/g, ''),
    html: body,
  });

  const previewUrl = nodemailer.getTestMessageUrl(info) || null;

  if (previewUrl) {
    logger.info('Ethereal email sent', {
      sender: sender.email,
      recipient,
      messageId: info.messageId,
      previewUrl,
    });
  }

  return {
    messageId: info.messageId,
    previewUrl,
  };
}
