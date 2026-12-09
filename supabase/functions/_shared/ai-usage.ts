// Shared helper: records token usage of every Gemini call in ai_usage.
// Numbers only (no prompt/answer content). Never throws.

export type AiUsageKind = 'mentor' | 'mentor_overview' | 'care_insight' | 'weather'

interface LogAiUsageArgs {
  userId: string | null
  kind: AiUsageKind
  model: string
  hasImage?: boolean
  // response.usageMetadata from @google/genai
  usage: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } | undefined | null
}

export async function logAiUsage(supabase: any, args: LogAiUsageArgs): Promise<void> {
  try {
    const { error } = await supabase.from('ai_usage').insert({
      user_id: args.userId,
      kind: args.kind,
      model: args.model,
      has_image: !!args.hasImage,
      input_tokens: args.usage?.promptTokenCount ?? 0,
      output_tokens: args.usage?.candidatesTokenCount ?? 0,
      thinking_tokens: args.usage?.thoughtsTokenCount ?? 0,
    })
    if (error) console.warn('ai_usage insert failed:', error.message)
  } catch (e) {
    console.warn('logAiUsage error:', e)
  }
}
