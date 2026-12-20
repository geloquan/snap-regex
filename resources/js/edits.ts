import { invoke } from '@tauri-apps/api/core';

export type Edit = { file: string; find: string; replace: string; create: boolean; delete: boolean };
export type PreviewResult = { files: number; output: string; edits: number };
export type ApplyResult = PreviewResult;

export function errorMessage(caught: unknown, fallback: string) {
    if (caught instanceof Error) return caught.message;
    if (typeof caught === 'string') return caught;
    if (caught && typeof caught === 'object' && 'message' in caught) {
        const message = (caught as { message?: unknown }).message;
        if (typeof message === 'string') return message;
    }
    return fallback;
}

const EDIT_BLOCK =
    /(?:^|\n)\s*FILE:\s*([^\r\n]+)\s*\r?\n\s*FIND:\s*```[^\r\n]*\r?\n([\s\S]*?)\r?\n```\s*\r?\n\s*REPLACE:\s*```[^\r\n]*\r?\n([\s\S]*?)\r?\n```/g;
const CREATE_BLOCK = /(?:^|\n)\s*CREATE:\s*([^\r\n]+)\s*\r?\n\s*```[^\r\n]*\r?\n([\s\S]*?)\r?\n```/g;
const DELETE_BLOCK = /(?:^|\n)\s*DELETE:\s*([^\r\n]+)\s*(?=\r?\n|$)/g;

function normalizeBlock(value: string) {
    return value.replace(/\r\n/g, '\n');
}

export function parseEdits(response: string): Edit[] {
    const edits: Edit[] = [];
    for (const match of response.matchAll(EDIT_BLOCK)) {
        edits.push({
            file: match[1].trim(),
            find: normalizeBlock(match[2]),
            replace: normalizeBlock(match[3]),
            create: false,
            delete: false,
        });
    }
    for (const match of response.matchAll(CREATE_BLOCK)) {
        edits.push({ file: match[1].trim(), find: '', replace: normalizeBlock(match[2]), create: true, delete: false });
    }
    for (const match of response.matchAll(DELETE_BLOCK)) {
        edits.push({ file: match[1].trim(), find: '', replace: '', create: false, delete: true });
    }
    if (edits.length === 0) throw new Error('No FILE/FIND/REPLACE, CREATE, or DELETE edit blocks were found.');
    return edits;
}

export async function previewEdits(target: string, edits: Edit[], signal: AbortSignal): Promise<PreviewResult> {
    if (signal.aborted) throw new DOMException('Preview cancelled.', 'AbortError');
    return invoke<PreviewResult>('preview_edits', { target, edits });
}

export async function applyEdits(target: string, edits: Edit[], signal: AbortSignal): Promise<ApplyResult> {
    if (signal.aborted) throw new DOMException('Apply cancelled.', 'AbortError');
    return invoke<ApplyResult>('apply_edits', { target, edits });
}
