import { z } from "zod";
import { contextSchema, factCodes, optionsSchema, renderTemplate, type DraftContent } from "./model.ts";

const planSchema = z.object({
  finding: z.enum(["none", ...factCodes]),
  approach: z.enum(["review","share","ask"]),
  mentionCaseStudy: z.boolean(),
}).strict();

const phrasing = {
  en: {
    generic: "Hello", greeting: "Hello", thanks: "Thank you", from: "A note from",
    title_missing: "The sampled HTML had no nonempty page title.",
    description_missing: "The sampled HTML had no nonempty meta description.",
    alt_missing: "Some images in the sample lacked alt attributes.",
    viewport_missing: "The sampled HTML had no viewport declaration.",
    unencrypted_transport: "The audited HTML was served over HTTP.",
    review: "Would a brief review be useful?", share: "May I share a few practical suggestions?", ask: "Is this something you are looking at?",
    followup: "I wanted to follow up on my earlier note.", intro: "I’m reaching out about",
    service: "One service we offer is", caseStudy: "A related example from our work",
    opener: "Is now a good time for a quick question?", closing: "Invite them to suggest a better time if they’re busy.",
  },
  es: {
    generic: "Hola", greeting: "Hola", thanks: "Gracias", from: "Un mensaje de",
    title_missing: "El HTML de la muestra no tenía un título de página con contenido.",
    description_missing: "El HTML de la muestra no tenía una metadescripción con contenido.",
    alt_missing: "Algunas imágenes de la muestra carecían de atributo alt.",
    viewport_missing: "El HTML de la muestra no tenía una declaración de ventana gráfica.",
    unencrypted_transport: "El HTML auditado se sirvió por HTTP.",
    review: "¿Les sería útil una revisión breve?", share: "¿Puedo compartir algunas sugerencias prácticas?", ask: "¿Es un tema que están evaluando?",
    followup: "Quería retomar mi mensaje anterior.", intro: "Me pongo en contacto en relación con",
    service: "Uno de nuestros servicios es", caseStudy: "Un ejemplo relacionado de nuestro trabajo",
    opener: "¿Es buen momento para una pregunta breve?", closing: "Si no es buen momento, pregunte qué horario les conviene.",
  },
  fr: {
    generic: "Bonjour", greeting: "Bonjour", thanks: "Merci", from: "Un message de",
    title_missing: "Le code HTML échantillonné ne contenait aucun titre de page non vide.",
    description_missing: "Le code HTML échantillonné ne contenait aucune méta-description non vide.",
    alt_missing: "Certaines images de l’échantillon n’avaient pas d’attribut alt.",
    viewport_missing: "Le code HTML échantillonné n’avait pas de déclaration de zone d’affichage.",
    unencrypted_transport: "Le code HTML audité a été servi via HTTP.",
    review: "Une brève revue vous serait-elle utile ?", share: "Puis-je vous proposer quelques pistes concrètes ?", ask: "Est-ce un sujet que vous examinez ?",
    followup: "Je me permets de revenir sur mon message précédent.", intro: "Je vous contacte au sujet de",
    service: "L’un de nos services est", caseStudy: "Un exemple tiré de nos travaux",
    opener: "Avez-vous un instant pour une question rapide ?", closing: "Si la personne est occupée, demandez-lui quel créneau lui conviendrait.",
  },
};

export const draftInputSchema = z.object({context: contextSchema, options: optionsSchema});
export type DraftInput = z.infer<typeof draftInputSchema>;

export function compilePlan(plan: unknown, input: DraftInput) {
  const signed = planSchema.parse(plan);
  const { context, options } = input;
  const evidence = context.facts.find(f => f.code === signed.finding && options.findings.includes(f.code));
  if (signed.finding !== "none" && !evidence) throw new Error("Unsupported evidence reference");
  if (options.findings.length && !evidence) throw new Error("Selected findings must ground the draft");
  if (signed.mentionCaseStudy && !context.caseStudy) throw new Error("Unsupported case study");
  const p = phrasing[options.language];
  const greet = options.recipient ? p.greeting + " {{recipient}}" : p.generic;
  const observation = evidence ? p[evidence.code] : "";
  const intro = context.company ? p.intro + " {{company}}." : "";
  const service = context.service ? p.service + " {{service}}." : "";
  const study = signed.mentionCaseStudy ? p.caseStudy + " — {{case_study}}." : "";
  const ask = p[signed.approach];
  const signature = context.sender ? "\n{{sender}}" : "";
  const pieces = [greet + ",", intro, observation, service, study, ask, p.thanks + signature].filter(Boolean);
  const content: DraftContent = {
    subject: context.service ? "{{service}}" + (context.sender ? " — " + p.from + " {{sender}}" : "") : context.sender ? p.from + " {{sender}}" : ask,
    email: pieces.join("\n\n"),
    followup: [greet + ",", p.followup, ask, p.thanks + signature].join("\n\n"),
    whatsapp: [greet + ".", observation, ask].filter(Boolean).join(" "),
    call: [greet + ".", p.opener, observation, service, ask, p.closing].filter(Boolean).join(" "),
  };
  return {content: renderTemplate(content, templateVariables(input)), finding: evidence?.code ?? null};
}

export function templateVariables({context,options}: DraftInput) {
  return {company: context.company, service: context.service, sender: context.sender, recipient: options.recipient, case_study: context.caseStudy};
}

export const limits = {outputTokens: 192, inputTokens: 4096, attemptMicros: 5000};
export const supportedModels = {
  "gpt-6-luna": {input: 0.1, output: 0.5},
  "gpt-5.4-mini": {input: 0.75, output: 4.5},
} as const;
export type DraftModel = keyof typeof supportedModels;
export class DraftProviderError extends Error {
  readonly kind: "rate_limited" | "failed";
  readonly retryAfter: number;
  constructor(kind: DraftProviderError["kind"], retryAfter = 0) {
    super(kind);
    this.kind = kind;
    this.retryAfter = retryAfter;
  }
}

export const planJsonSchema = {
    type: "object", additionalProperties: false,
    properties: {
      finding: {type: "string", enum: ["none", ...factCodes]},
      approach: {type: "string", enum: ["review","share","ask"]},
      mentionCaseStudy: {type: "boolean"},
    },
    required: ["finding","approach","mentionCaseStudy"],
};

export const draftPlanInstructions = "Select one provided evidence code (or none if no codes are provided) and a polite outreach approach. Use case study only if available. Output only the required plan. Do not write prose, request data or tools, or assume consent. Direct tone favors asking, warm tone favors sharing, and formal tone favors a review.";

export function draftPlanContext({context,options}: DraftInput) {
  return JSON.stringify({language: options.language,tone: options.tone,
    findings: options.findings.filter(code => context.facts.some(fact => fact.code === code)),
    caseStudyAvailable: Boolean(context.caseStudy), serviceAvailable: Boolean(context.service)});
}

const responseSchema = z.object({
  status: z.literal("completed"), model: z.string().max(100),
  output: z.array(z.object({type: z.string(),content: z.array(z.object({type: z.string(),text: z.string().optional()})).optional()})),
  usage: z.object({input_tokens: z.number().int().min(0).max(limits.inputTokens),output_tokens: z.number().int().min(0).max(limits.outputTokens)}),
});

export async function requestDraftPlan(input: DraftInput, config: {model: DraftModel; key: string}, request = fetch) {
  const data = draftInputSchema.parse(input);
  // Send only approved codes and abstract preferences. Personalization is interpolated locally.
  const response = await request("https://api.openai.com/v1/responses", {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12000),
    headers: {Authorization: "Bearer " + config.key, "Content-Type": "application/json"},
    body: JSON.stringify({
      model: config.model, store: false, tools: [], max_output_tokens: limits.outputTokens, reasoning: {effort: "none"},
      instructions: draftPlanInstructions,
      input: draftPlanContext(data),
      text: {format: {type:"json_schema",name:"grounded_outreach_plan",strict:true,schema:planJsonSchema}},
    }),
  }).catch(() => { throw new DraftProviderError("failed"); });
  const payload = await readProviderJson(response);
  try {
    const parsed = responseSchema.parse(payload);
    const message = parsed.output.filter(item=>item.type==="message").flatMap(item=>item.content ?? []);
    if(message.length!==1 || message[0].type!=="output_text" || !message[0].text) throw new Error("No valid response");
    const result = compilePlan(JSON.parse(message[0].text),data);
    const price = supportedModels[config.model];
    const micros = Math.ceil(parsed.usage.input_tokens * price.input + parsed.usage.output_tokens * price.output);
    return {...result, model: parsed.model, inputTokens: parsed.usage.input_tokens, outputTokens: parsed.usage.output_tokens, micros};
  } catch {
    throw new DraftProviderError("failed");
  }
}

export async function readProviderJson(response: Response): Promise<unknown> {
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    const after = Number(response.headers.get("retry-after"));
    throw new DraftProviderError(response.status === 429 ? "rate_limited" : "failed", Number.isFinite(after) ? Math.max(0,after) : 0);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, body = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 48_000) {
        await reader.cancel();
        throw new DraftProviderError("failed");
      }
      body += decoder.decode(chunk.value,{stream:true});
    }
    return JSON.parse(body + decoder.decode());
  } catch {
    throw new DraftProviderError("failed");
  }
}
