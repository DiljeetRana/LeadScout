import { z } from "zod";

export const languages = ["en", "es", "fr"] as const;
export const tones = ["direct", "warm", "formal"] as const;
export const factCodes = ["title_missing", "description_missing", "alt_missing", "viewport_missing", "unencrypted_transport"] as const;
export const channels = ["subject","email","followup","whatsapp","call"] as const;
export const channelLabels = {subject:"Email subject",email:"Email body",followup:"Follow-up",whatsapp:"WhatsApp draft",call:"Cold-call script"};
export const contentSchema = z.object(Object.fromEntries(channels.map(key => [key, z.string().trim().min(1).max(key === "subject" ? 160 : 3000)])) as Record<typeof channels[number], z.ZodString>).strict();
export type DraftContent = z.infer<typeof contentSchema>;
export const optionsSchema = z.object({
  language: z.enum(languages), tone: z.enum(tones),
  service: z.string().max(160), recipient: z.string().trim().max(80),
  findings: z.array(z.enum(factCodes)).max(3).refine(list => new Set(list).size === list.length),
}).strict();
export type DraftOptions = z.infer<typeof optionsSchema>;
export const evidenceSchema = z.object({
  audit: z.uuid(), code: z.enum(factCodes), observedAt: z.string(), expires: z.string(), toolVersion: z.string(),
});
export const contextSchema = z.object({
  sender: z.string().max(120), service: z.string().max(160),
  caseStudy: z.string().max(250), company: z.string().max(160),
  facts: z.array(evidenceSchema).max(5),
});
export type DraftContext = z.infer<typeof contextSchema>;

export function safeDraftField(value: string) {
  return !/[<>]|\{\{|\}\}|https?:\/\/|www\.|\b(?:mailto|javascript|data|tel):|[\u0000-\u0008\u000b\u000c\u000e-\u001f]|[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu.test(value);
}

export function renderTemplate(source: DraftContent, variables: Record<string, string>) {
  const missing = new Set<string>();
  const result = {} as DraftContent;
  for (const field of channels) {
    result[field] = source[field].replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, key: string) => {
      const value = Object.hasOwn(variables, key) ? variables[key] : "";
      if (!value) missing.add(key);
      return value;
    });
  }
  const parsed = contentSchema.safeParse(result);
  if (missing.size) throw new Error("Missing template variables: " + [...missing].join(", "));
  if (!parsed.success || !channels.every(key => safeDraftField(parsed.data[key]))) throw new Error("Use complete plain text without links or unresolved variables.");
  return parsed.data;
}
