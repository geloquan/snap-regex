export type PreviewRequest = { target: string; text: string };
export type PreviewResult = { files: number; output: string };

export async function previewEdits(request: PreviewRequest, signal: AbortSignal): Promise<PreviewResult> {
  const response = await fetch('/api/edits/preview', {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Accept: 'application/json'},
    body: JSON.stringify(request),
    signal,
  });

  if (!response.ok) {
    throw new Error(`Preview failed (HTTP ${response.status}).`);
  }

  return (await response.json()) as PreviewResult;
}
