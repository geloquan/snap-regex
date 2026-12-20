export const PRE_PROMPT = `Express every code change as find/replace edits, one block per edit, in exactly this format:

FILE: <path relative to the target>
FIND:
\`\`\`
<exact existing text, copied verbatim>
\`\`\`
REPLACE:
\`\`\`
<new text>
\`\`\`

Rules:
- FIND must match the existing file exactly, whitespace included, and occur only once.
- Use only as much context as FIND needs to be unique.
- To create a file, write CREATE: <path> followed by one fenced block with the full contents.
- To delete a file, write DELETE: <path> on its own line. Only delete files explicitly requested by the user.
- Use paths relative to the target and never use absolute paths or parent-directory segments.
- Explanations are allowed outside the blocks.`;
