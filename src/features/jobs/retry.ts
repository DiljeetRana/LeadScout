export function retryDelaySeconds(
  attempt: number,
  retryAfterSeconds = 0,
  random = Math.random,
) {
  const exponential = Math.min(300, 5 * 2 ** Math.max(0, attempt - 1));
  const jitter = Math.ceil(exponential * (0.5 + random() * 0.5));
  const retryAfter = Number.isFinite(retryAfterSeconds)
    ? Math.ceil(retryAfterSeconds)
    : 0;
  return Math.min(86_400, Math.max(jitter, retryAfter));
}
