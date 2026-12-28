import nodemailer, { type SendMailOptions } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import { z } from "zod";
import { deliveryAddress, type Mail } from "./resend.ts";

const smtpSettings = z.object({
  SMTP_HOST: z.string().trim().max(253).regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?$/i),
  SMTP_PORT: z.literal("465"),
  SMTP_USER: deliveryAddress,
  SMTP_PASS: z.string().min(1),
  SMTP_FROM: z.string().trim().max(320).regex(/^[^\r\n]+$/),
});

export function parseSmtpSettings(env: Record<string, string | undefined>) {
  const parsed = smtpSettings.safeParse(env);
  if (!parsed.success) return null;
  const settings = parsed.data;
  const formatted = /^([^<>]+)\s+<([^<>]+)>$/.exec(settings.SMTP_FROM);
  const from = deliveryAddress.safeParse(formatted?.[2] ?? settings.SMTP_FROM);
  if (!from.success) return null;
  return {host:settings.SMTP_HOST, user:settings.SMTP_USER, pass:settings.SMTP_PASS,
    from:from.data, name:formatted?.[1].trim() ?? ""};
}

type SmtpTransportFactory = (options: SMTPTransport.Options) => {
  sendMail(message: SendMailOptions & {signal:AbortSignal}):Promise<{accepted:string[]}>;
  close():void;
};

export async function sendSmtpPreview(mail: Mail, settings: NonNullable<ReturnType<typeof parseSmtpSettings>>,
  createTransport: SmtpTransportFactory = options=>nodemailer.createTransport(options)) {
  if (mail.from !== settings.from) return "failed";
  const transport = createTransport({
    host:settings.host, port:465, secure:true,
    auth:{user:settings.user,pass:settings.pass},
    tls:{servername:settings.host,minVersion:"TLSv1.2"},
    connectionTimeout:5000,greetingTimeout:4000,socketTimeout:7000,
    disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false,
  });
  try {
    const message = {
      from:{name:settings.name,address:settings.from},
      to:mail.recipient,
      envelope:{from:settings.from,to:[mail.recipient]},
      messageId:"<leadscout-"+mail.id+"@"+settings.from.split("@")[1]+">",
      subject:mail.subject,text:mail.body,signal:AbortSignal.timeout(11000),
    };
    const result = await transport.sendMail(message);
    return result.accepted.some((address: string) => address.toLowerCase()===mail.recipient) ? "accepted" : "failed";
  } catch (error) {
    const response = z.object({responseCode:z.number().int()}).safeParse(error);
    return response.success&&response.data.responseCode>=400&&response.data.responseCode<600 ? "failed" : "unknown";
  } finally {
    transport.close();
  }
}
