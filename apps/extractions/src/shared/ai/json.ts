/** Helpers shared by every AI job. */

/** Finds the JSON object in a model's reply, also when it is wrapped in a code fence. */
export function parseJsonReply(reply: string): unknown {
  const text = reply.trim()
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  const candidate = fenced?.[1]?.trim() ?? text
  const start = candidate.indexOf("{")
  const end = candidate.lastIndexOf("}")
  const slice =
    start >= 0 && end > start ? candidate.slice(start, end + 1) : candidate
  return JSON.parse(slice)
}
