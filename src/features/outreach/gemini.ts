import { z } from "zod";
import { compilePlan, draftInputSchema, draftPlanContext, draftPlanInstructions,
  DraftProviderError, limits, planJsonSchema, readProviderJson, type DraftInput } from "./generation.ts";

export const geminiModel = "gemini-3.5-flash-lite" as const;
const maxOutputTokens = 256;
const tokenCount = z.number().int().nonnegative();
const reply = z.object({
  modelVersion: z.string().min(1).max(100),
  candidates: z.tuple([z.object({
    finishReason: z.literal("STOP"),
    content: z.object({parts: z.array(z.object({text: z.string().optional(), thought: z.boolean().optional()}))}),
  })]),
  usageMetadata: z.object({
    promptTokenCount: tokenCount.max(limits.inputTokens),
    candidatesTokenCount: tokenCount,
    thoughtsTokenCount: tokenCount.default(0),
  }),
});

export async function requestGeminiDraftPlan(input: DraftInput, key: string, request = fetch) {
  const data = draftInputSchema.parse(input);
  const response = await request("https://generativelanguage.googleapis.com/v1beta/models/"+geminiModel+":generateContent", {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12000),
    headers: {"x-goog-api-key": key,"Content-Type":"application/json"},
    body: JSON.stringify({
      systemInstruction: {parts:[{text:draftPlanInstructions}]},
      contents: [{role:"user",parts:[{text:draftPlanContext(data)}]}],
      generationConfig: {
        candidateCount:1, maxOutputTokens, thinkingConfig:{thinkingLevel:"minimal"},
        responseFormat:{text:{mimeType:"APPLICATION_JSON",schema:planJsonSchema}},
      },
    }),
  }).catch(() => { throw new DraftProviderError("failed"); });
  const payload = await readProviderJson(response);
  try {
    const parsed = reply.parse(payload);
    const {promptTokenCount:inputTokens,candidatesTokenCount,thoughtsTokenCount} = parsed.usageMetadata;
    const outputTokens = candidatesTokenCount + thoughtsTokenCount;
    if (outputTokens > maxOutputTokens) throw new Error("Output budget exceeded");
    const text = parsed.candidates[0].content.parts.filter(part => !part.thought).map(part => part.text ?? "").join("");
    const result = compilePlan(JSON.parse(text),data);
    // Count at published paid rates to keep the shared budget conservative even on the free tier.
    const micros = Math.ceil(inputTokens * 0.30 + outputTokens * 2.50);
    return {...result,model:parsed.modelVersion,inputTokens,outputTokens,micros};
  } catch {
    throw new DraftProviderError("failed");
  }
}
