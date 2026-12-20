import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import {getCurrentWindow, LogicalSize} from '@tauri-apps/api/window';
import { openUrl } from '@tauri-apps/plugin-opener';
import { ask, open } from '@tauri-apps/plugin-dialog';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Diff, type FileData, Hunk, parseDiff } from 'react-diff-view';
import 'react-diff-view/style/index.css';
import { fetchLaravelVersion } from './api';
import { applyEdits, type Edit, errorMessage, parseEdits, previewEdits } from './edits';
import { PRE_PROMPT } from './prePrompt';
import { defaultSettings, loadSettings, saveSettings, type Settings } from './settings';

type ApiStatus = { state: 'loading' } | { state: 'ready'; version: string } | { state: 'error'; message: string };

const label = 'text-[13px] font-medium text-stone-400';
const repositoryUrl = 'https://github.com/geloquan/snap-regex';
const licenseUrl = `${repositoryUrl}/blob/main/LICENSE.md`;

function openExternalUrl(url: string, desktop: boolean) {
    if (desktop) {
        void openUrl(url).catch((error: unknown) => {
            console.error('Could not open external link.', error);
        });
    } else {
        window.open(url, '_blank', 'noopener,noreferrer');
    }
}

function CopyButton({ value, className }: { value: string; className: string }) {
    const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

    const copy = () => {
        void navigator.clipboard.writeText(value).then(
            () => setStatus('copied'),
            () => setStatus('failed'),
        );
        window.setTimeout(() => setStatus('idle'), 1500);
    };

    return (
        <button className={className} disabled={value === ''} onClick={copy} type="button">
            {status === 'copied' ? 'Copied' : status === 'failed' ? 'Copy failed' : 'Copy'}
        </button>
    );
}

function DisplayModeSelect({
    mode,
    onChange,
    className,
}: {
    mode: Settings['displayMode'];
    onChange: (mode: Settings['displayMode']) => void;
    className: string;
}) {
    return (
        <label className="flex items-center gap-2 text-xs text-stone-500">
            <span className="sr-only">Display mode</span>
            <select
                aria-label="Display mode"
                className={`${className} px-2 py-1 text-xs`}
                onChange={(event) => onChange(event.target.value as Settings['displayMode'])}
                value={mode}
            >
                <option value="full">Full</option>
                <option value="pocket">Pocket</option>
                <option value="brutal">Brutal</option>
            </select>
        </label>
    );
}

function countChanges(file: FileData) {
    let added = 0;
    let removed = 0;
    for (const hunk of file.hunks) {
        for (const change of hunk.changes) {
            if (change.type === 'insert') added++;
            else if (change.type === 'delete') removed++;
        }
    }
    return { added, removed };
}

function DiffFile({ file, viewType }: { file: FileData; viewType: 'split' | 'unified' }) {
    const [open, setOpen] = useState(true);
    const { added, removed } = countChanges(file);
    const path = file.type === 'delete' ? file.oldPath : file.newPath;
    const label = file.type === 'rename' ? `${file.oldPath} → ${file.newPath}` : path;

    return (
        <div className="overflow-hidden rounded border border-stone-800">
            <button
                aria-expanded={open}
                className="flex w-full items-center justify-between gap-3 border-b border-stone-800 bg-stone-900 px-3 py-2 text-left hover:bg-stone-800/70 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-orange-400"
                onClick={() => setOpen((previous) => !previous)}
                type="button"
            >
                <span className="flex min-w-0 items-center gap-2">
                    <span className="text-xs text-stone-500">{open ? '▾' : '▸'}</span>
                    <span className="truncate font-mono text-xs text-stone-200">{label}</span>
                    <span className="font-mono text-[11px] text-stone-500">{file.type}</span>
                </span>
                <span className="shrink-0 font-mono text-xs tabular-nums">
                    <span className="text-emerald-400">+{added}</span> <span className="text-rose-400">−{removed}</span>
                </span>
            </button>
            {open && (
                <div className="diff-dark overflow-x-auto">
                    <Diff diffType={file.type} hunks={file.hunks} viewType={viewType}>
                        {(hunks) => hunks.map((hunk) => <Hunk key={hunk.content} hunk={hunk} />)}
                    </Diff>
                </div>
            )}
        </div>
    );
}

function DiffSection({ diffText, secondary }: { diffText: string; secondary: string }) {
    const [viewType, setViewType] = useState<'split' | 'unified'>('unified');
    const files = useMemo<FileData[]>(() => {
        if (diffText.trim() === '') return [];
        try {
            return parseDiff(diffText, { nearbySequences: 'zip' });
        } catch {
            return [];
        }
    }, [diffText]);

    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
                <span className={label}>
                    Diffs {files.length > 0 && `· ${files.length} file${files.length === 1 ? '' : 's'}`}
                </span>
                <div className="flex items-center gap-2">
                    {(['unified', 'split'] as const).map((mode) => (
                        <button
                            aria-pressed={viewType === mode}
                            className={`${secondary} px-2 py-1 text-xs ${viewType === mode ? 'border-orange-500 text-orange-400' : ''}`}
                            key={mode}
                            onClick={() => setViewType(mode)}
                            type="button"
                        >
                            {mode === 'unified' ? 'Unified' : 'Split'}
                        </button>
                    ))}
                </div>
            </div>
            {files.length === 0 ? (
                <div className="rounded border border-dashed border-stone-800 px-4 py-5 text-left text-sm text-stone-500">
                    <p>
                        {diffText.trim() === ''
                            ? 'File diffs appear here after Proceed.'
                            : 'Response is not a unified diff.'}
                    </p>
                </div>
            ) : (
                files.map((file, index) => (
                    <DiffFile
                        file={file}
                        key={`${index}-${file.oldRevision}-${file.newRevision}`}
                        viewType={viewType}
                    />
                ))
            )}
        </div>
    );
}

export default function DesktopApp() {
    const [apiStatus, setApiStatus] = useState<ApiStatus>({ state: 'loading' });
    const [attempt, setAttempt] = useState(0);
    const [settings, setSettings] = useState<Settings>(defaultSettings);
    const [loaded, setLoaded] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [dragging, setDragging] = useState(false);
    const [output, setOutput] = useState('');
    const [parsedEdits, setParsedEdits] = useState<Edit[]>([]);
    const [applied, setApplied] = useState(false);
    const [showPrePrompt, setShowPrePrompt] = useState(false);
    const [showTechStack, setShowTechStack] = useState(false);
    const [pasteStatus, setPasteStatus] = useState<'idle' | 'pasted' | 'failed'>('idle');
    const jobController = useRef<AbortController | null>(null);

    const desktop = isTauri();
    const pocket = settings.displayMode !== 'full';
    const brutal = settings.displayMode === 'brutal';
    const canBrowse = desktop && settings.fsAccess === 'granted';
    const canProceed =
        !busy &&
        (!desktop || settings.fsAccess === 'granted') &&
        settings.target.trim() !== '' &&
        settings.text.trim() !== '';

    const update = (patch: Partial<Settings>) => setSettings((previous) => ({ ...previous, ...patch }));

    const requestAccess = async () => {
        try {
            const granted = await ask(
                'Snap Regex uses the file or folder locations you choose to process edits. Dragging or selecting a file only provides its path; it does not upload the file contents. Allow file access?',
                { title: 'File access', kind: 'info', okLabel: 'Allow', cancelLabel: 'Not now' },
            );
            update({ fsAccess: granted ? 'granted' : 'denied' });
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : 'Could not request file access.');
        }
    };

    useEffect(() => {
        void loadSettings().then((saved) => {
            setSettings(saved);
            setLoaded(true);
        });
    }, []);

    useEffect(() => {
        if (loaded && desktop && settings.fsAccess !== 'granted') {
            void requestAccess();
        }
    }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!loaded) return;
        const timer = window.setTimeout(() => void saveSettings(settings), 400);
        return () => window.clearTimeout(timer);
    }, [loaded, settings]);

    useEffect(() => {
        if (!canBrowse) return;
        let cancelled = false;
        let unlisten: (() => void) | undefined;

        void getCurrentWebview()
            .onDragDropEvent((event) => {
                const payload = event.payload;
                if (payload.type === 'enter' || payload.type === 'over') {
                    setDragging(true);
                } else if (payload.type === 'leave') {
                    setDragging(false);
                } else if (payload.type === 'drop') {
                    setDragging(false);
                    if (payload.paths.length !== 1) {
                        setError('Drop one file or folder at a time.');
                        return;
                    }
                    setError(null);
                    setOutput('');
                    update({ target: payload.paths[0] });
                }
            })
            .then((stop) => {
                if (cancelled) stop();
                else unlisten = stop;
            });

        return () => {
            cancelled = true;
            unlisten?.();
            setDragging(false);
        };
    }, [canBrowse]); // eslint-disable-line react-hooks/exhaustive-deps

    const browse = async (directory: boolean) => {
        setError(null);
        try {
            const picked = await open({ directory, multiple: false });
            if (typeof picked === 'string') {
                update({ target: picked });
                setOutput('');
            }
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : 'Could not open the file picker.');
        }
    };

    const proceed = async () => {
        if (!canProceed) return;
        jobController.current?.abort();
        const controller = new AbortController();
        jobController.current = controller;

        setBusy(true);
        setError(null);
        setOutput('');
        try {
            const edits = parseEdits(settings.text);
            const { output: returned } = await previewEdits(settings.target.trim(), edits, controller.signal);
            setParsedEdits(edits);
            setApplied(false);
            setOutput(returned);
        } catch (caught) {
            if (!controller.signal.aborted) {
                setError(errorMessage(caught, 'The request failed.'));
            }
        } finally {
            setBusy(false);
        }
    };

    const applyAll = async () => {
        if (parsedEdits.length === 0 || !canBrowse) return;
        setBusy(true);
        setError(null);
        try {
            const { output: returned } = await applyEdits(
                settings.target.trim(),
                parsedEdits,
                new AbortController().signal,
            );
            setOutput(returned);
            setApplied(true);
        } catch (caught) {
            setError(errorMessage(caught, 'Could not apply edits.'));
        } finally {
            setBusy(false);
        }
    };

    const clearText = () => {
        update({ text: '' });
        setError(null);
        setOutput('');
        setParsedEdits([]);
        setApplied(false);
    };

    const pasteResponse = async () => {
        try {
            const value = await navigator.clipboard.readText();
            if (value === '') {
                setError('Clipboard is empty.');
                return;
            }
            update({ text: value });
            setPasteStatus('pasted');
            setError(null);
            window.setTimeout(() => setPasteStatus('idle'), 1500);
        } catch {
            setPasteStatus('failed');
            setError('Could not read the clipboard. Allow clipboard access and try again.');
            window.setTimeout(() => setPasteStatus('idle'), 2500);
        }
    };

    useEffect(() => {
        const controller = new AbortController();

        setApiStatus({ state: 'loading' });
        void fetchLaravelVersion(controller.signal)
            .then(({ laravel }) => setApiStatus({ state: 'ready', version: laravel }))
            .catch((error: unknown) => {
                if (!controller.signal.aborted) {
                    setApiStatus({
                        state: 'error',
                        message: error instanceof Error ? error.message : 'The API request failed.',
                    });
                }
            });

        return () => controller.abort();
    }, [attempt]);

    const field =
        'rounded border border-stone-800 bg-stone-950 text-stone-100 placeholder:text-stone-600 focus-visible:border-stone-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400';
    const secondary =
        'rounded border border-stone-700 px-3 py-2 text-sm text-stone-200 hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400';
    const lines = settings.text === '' ? 0 : settings.text.split('\n').length;
    const windowMinWidth =
        settings.displayMode === 'full' ? 900 : settings.displayMode === 'pocket' ? 700 : 560;
    const windowMinHeight =
        settings.displayMode === 'full' ? 600 : settings.displayMode === 'pocket' ? 480 : 280;

    useEffect(() => {
        if (!desktop) return;
        void getCurrentWindow()
            .setMinSize(new LogicalSize(windowMinWidth, windowMinHeight))
            .catch((caught: unknown) => {
                console.error('Could not update the window minimum size.', caught);
            });
    }, [desktop, windowMinHeight, windowMinWidth]);

    useEffect(() => {
        if (!desktop) return;
        const appWindow = getCurrentWindow();
        const configureSize = async () => {
            try {
                if (brutal) {
                    const size = new LogicalSize(640, 520);
                    await appWindow.setMaxSize(size);
                    await appWindow.setSize(size);
                } else {
                    await appWindow.setMaxSize(undefined);
                }
            } catch (caught: unknown) {
                console.error('Could not update the predefined window size.', caught);
            }
        };
        void configureSize();
    }, [brutal, desktop]);

    useEffect(() => {
        if (!desktop) return;
        const appWindow = getCurrentWindow();
        void Promise.all([
            appWindow.setAlwaysOnTop(brutal && settings.alwaysOnTop),
            appWindow.setMaximizable(!brutal),
            appWindow.setMinimizable(!brutal),
        ]).catch((caught: unknown) => {
            console.error('Could not update the window controls.', caught);
        });

        if (!brutal) return;
        let cancelled = false;
        let unlisten: (() => void) | undefined;
        void appWindow
            .onCloseRequested(async (event) => {
                event.preventDefault();
                try {
                    const confirmed = await ask('Close Snap Regex?', {
                        title: 'Confirm close',
                        kind: 'warning',
                        okLabel: 'Close',
                        cancelLabel: 'Keep open',
                    });
                    if (confirmed && !cancelled) {
                        await appWindow.destroy();
                    }
                } catch (caught: unknown) {
                    console.error('Could not confirm closing the window.', caught);
                }
            })
            .then((stop) => {
                if (cancelled) stop();
                else unlisten = stop;
            });

        return () => {
            cancelled = true;
            unlisten?.();
        };
    }, [brutal, desktop, settings.alwaysOnTop]);

    return (
        <main
            className={`relative flex min-h-screen flex-col bg-stone-950 text-stone-200 ${
                brutal ? 'px-4 py-4' : 'px-6 py-6'
            }`}
        >
            {dragging && (
                <div className="pointer-events-none absolute inset-4 z-10 flex items-center justify-center rounded border border-dashed border-orange-500 bg-stone-950/90 text-sm text-orange-300">
                    Drop to set the target path
                </div>
            )}
            <section className={`mx-auto flex w-full max-w-4xl flex-1 flex-col ${brutal ? 'gap-3' : 'gap-4'}`}>
                <header
                    className={`flex items-center justify-between gap-4 border-b border-stone-800 ${pocket ? 'pb-2' : 'pb-4'}`}
                >
                    <div className="flex items-center gap-3">
                        <h1>
                            <button
                                aria-controls="tech-stack"
                                aria-expanded={showTechStack}
                                className="font-mono text-sm font-medium text-stone-100 underline decoration-stone-700 underline-offset-4 hover:text-orange-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400"
                                onClick={() => setShowTechStack((previous) => !previous)}
                                type="button"
                            >
                                Snap Regex
                            </button>
                        </h1>
                        <span className="font-mono text-xs text-stone-500">
                            {desktop ? 'Tauri desktop' : 'Web preview'}
                        </span>
                    </div>

                    <div className="flex items-center gap-2">
                        {!pocket && (
                            <DisplayModeSelect
                                className={secondary}
                                mode={settings.displayMode}
                                onChange={(displayMode) => update({ displayMode })}
                            />
                        )}
                        {!pocket && (
                            <div
                                className="flex items-center gap-2 text-xs text-stone-400"
                                role="status"
                                aria-live="polite"
                            >
                                <span
                                    className={`h-2 w-2 rounded-full ${
                                        apiStatus.state === 'ready'
                                            ? 'bg-emerald-400'
                                            : apiStatus.state === 'error'
                                              ? 'bg-rose-400'
                                              : 'animate-pulse bg-amber-400'
                                    }`}
                                    aria-label={`API ${apiStatus.state}`}
                                />
                                {apiStatus.state === 'loading' && 'Connecting…'}
                                {apiStatus.state === 'ready' && 'API connected'}
                                {apiStatus.state === 'error' && apiStatus.message}
                                {apiStatus.state === 'error' && (
                                    <button
                                        className="text-orange-400 underline underline-offset-2 hover:text-orange-300"
                                        onClick={() => setAttempt((previous) => previous + 1)}
                                        type="button"
                                    >
                                        Retry
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                </header>

                {pocket && (
                    <div className="flex justify-end">
                        <div className="flex items-center gap-2">
                            <DisplayModeSelect
                                className={secondary}
                                mode={settings.displayMode}
                                onChange={(displayMode) => update({ displayMode })}
                            />
                            {brutal && (
                                <button
                                    aria-pressed={settings.alwaysOnTop}
                                    className={`${secondary} ${settings.alwaysOnTop ? 'border-orange-500 text-orange-400' : ''}`}
                                    onClick={() => update({ alwaysOnTop: !settings.alwaysOnTop })}
                                    type="button"
                                >
                                    {settings.alwaysOnTop ? 'Always on top' : 'Stay on top'}
                                </button>
                            )}
                        </div>
                    </div>
                )}

                {!pocket && showTechStack && (
                    <aside
                        id="tech-stack"
                        className="rounded border border-stone-800 bg-stone-900 px-4 py-3 text-xs text-stone-400"
                    >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <h2 className="font-mono text-sm font-medium text-stone-200">Tech stack</h2>
                            <a
                                className="text-orange-400 underline underline-offset-2 hover:text-orange-300"
                                href={repositoryUrl}
                                onClick={(event) => {
                                    event.preventDefault();
                                    openExternalUrl(repositoryUrl, desktop);
                                }}
                                rel="noreferrer"
                                target="_blank"
                            >
                                View source on GitHub
                            </a>
                        </div>
                        <dl className="mt-3 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                            <div className="flex gap-2">
                                <dt className="text-stone-500">Language</dt>
                                <dd>Rust 1.99</dd>
                            </div>
                            <div className="flex gap-2">
                                <dt className="text-stone-500">Backend</dt>
                                <dd>Laravel Rust {apiStatus.state === 'ready' ? apiStatus.version : 'N/A'}</dd>
                            </div>
                            <div className="flex gap-2">
                                <dt className="text-stone-500">Web server</dt>
                                <dd>Axum + Tokio</dd>
                            </div>
                            <div className="flex gap-2">
                                <dt className="text-stone-500">Desktop</dt>
                                <dd>Tauri v2</dd>
                            </div>
                            <div className="flex gap-2">
                                <dt className="text-stone-500">Frontend</dt>
                                <dd>React + TypeScript + Vite</dd>
                            </div>
                            <div className="flex gap-2">
                                <dt className="text-stone-500">Database</dt>
                                <dd>PostgreSQL 17</dd>
                            </div>
                        </dl>
                        <p className="mt-3">
                            Licensed under{' '}
                            <a
                                className="text-orange-400 underline underline-offset-2 hover:text-orange-300"
                                href={licenseUrl}
                                onClick={(event) => {
                                    event.preventDefault();
                                    openExternalUrl(licenseUrl, desktop);
                                }}
                                rel="noreferrer"
                                target="_blank"
                            >
                                MIT
                            </a>
                            .
                        </p>
                    </aside>
                )}

                {!pocket && desktop && settings.fsAccess !== 'granted' && (
                    <div className="flex items-center justify-between gap-4 rounded border border-stone-800 border-l-2 border-l-orange-500 bg-stone-900 px-4 py-3 text-sm text-stone-300">
                        <span>
                            {settings.fsAccess === 'denied'
                                ? 'File access is off. Allow it to browse for files and folders.'
                                : 'Allow file access to choose a file or folder path.'}
                        </span>
                        <button className={secondary} onClick={() => void requestAccess()} type="button">
                            Allow file access
                        </button>
                    </div>
                )}

                {!pocket && (
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                            <label className={label} htmlFor="pre-prompt">
                                Pre-prompt
                            </label>
                            <div className="flex items-center gap-2">
                                <CopyButton className={`${secondary} px-2 py-1 text-xs`} value={PRE_PROMPT} />
                                <button
                                    aria-controls="pre-prompt"
                                    aria-expanded={showPrePrompt}
                                    className={`${secondary} px-2 py-1 text-xs`}
                                    onClick={() => setShowPrePrompt((previous) => !previous)}
                                    type="button"
                                >
                                    {showPrePrompt ? 'Hide' : 'View'}
                                </button>
                            </div>
                        </div>
                        {showPrePrompt && (
                            <textarea
                                id="pre-prompt"
                                className={`${field} h-32 resize-y overflow-auto bg-stone-900 p-3 font-mono text-xs leading-relaxed text-stone-400`}
                                readOnly
                                value={PRE_PROMPT}
                            />
                        )}
                    </div>
                )}

                <div className="flex flex-col gap-2">
                    <label className={label} htmlFor="target">
                        What dir/file?
                    </label>
                    <div className="flex gap-2">
                        <input
                            id="target"
                            className={`${field} min-w-0 flex-1 px-3 py-2 font-mono text-sm`}
                            disabled={desktop && !canBrowse}
                            onChange={(event) => update({ target: event.target.value })}
                            placeholder={
                                canBrowse || !desktop
                                    ? 'Drop a file or folder, or type a path…'
                                    : 'Allow file access to choose a path'
                            }
                            spellCheck={false}
                            type="text"
                            value={settings.target}
                        />
                        {!pocket && (
                            <>
                                <button
                                    className={secondary}
                                    disabled={!canBrowse}
                                    onClick={() => void browse(false)}
                                    type="button"
                                >
                                    Browse file
                                </button>
                                <button
                                    className={secondary}
                                    disabled={!canBrowse}
                                    onClick={() => void browse(true)}
                                    type="button"
                                >
                                    Browse folder
                                </button>
                            </>
                        )}
                    </div>
                </div>

                <div className="flex min-h-0 flex-1 flex-col gap-2">
                    <div className="flex items-baseline justify-between">
                        <label className={label} htmlFor="text">
                            Code or LLM response
                        </label>
                        {!brutal && (
                            <span className="font-mono text-xs tabular-nums text-stone-500">
                                {lines} lines · {settings.text.length} chars
                            </span>
                        )}
                    </div>
                    {brutal ? (
                        <button
                            className={`${secondary} flex min-h-12 items-center justify-center`}
                            onClick={() => void pasteResponse()}
                            type="button"
                        >
                            {pasteStatus === 'pasted' ? 'Pasted' : pasteStatus === 'failed' ? 'Paste failed' : 'Paste'}
                        </button>
                    ) : (
                        <textarea
                            id="text"
                            autoCapitalize="off"
                            autoComplete="off"
                            autoCorrect="off"
                            autoFocus
                            className={`${field} min-h-80 flex-1 resize-y overflow-auto whitespace-pre p-4 font-mono text-sm leading-relaxed`}
                            onChange={(event) => update({ text: event.target.value })}
                            onKeyDown={(event) => {
                                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                                    event.preventDefault();
                                    void proceed();
                                }
                            }}
                            placeholder="Paste code in any language, or the whole chatbot response…"
                            spellCheck={false}
                            value={settings.text}
                            wrap="off"
                        />
                    )}
                </div>

                <div
                    className={`flex justify-between gap-4 ${brutal ? 'flex-col items-stretch' : 'items-center'}`}
                >
                    <p
                        className={`min-w-0 text-sm ${brutal ? 'break-words whitespace-normal' : 'truncate'}`}
                        role="status"
                        aria-live="polite"
                    >
                        {error && <span className="text-rose-400">{error}</span>}
                    </p>
                    <div className={`flex shrink-0 items-center gap-2 ${brutal ? 'justify-end' : ''}`}>
                        <button className={secondary} disabled={settings.text === ''} onClick={clearText} type="button">
                            Clear
                        </button>
                        <button
                            className="rounded bg-orange-500 px-4 py-2 text-sm font-medium text-stone-950 hover:bg-orange-400 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300"
                            disabled={!canProceed}
                            onClick={() => void proceed()}
                            type="button"
                        >
                            {busy ? 'Working…' : 'Proceed (Ctrl+Enter)'}
                        </button>
                    </div>
                </div>

                {!brutal && <DiffSection diffText={output} secondary={secondary} />}
                {parsedEdits.length > 0 && (
                    <div className="flex items-center justify-between rounded border border-stone-800 bg-stone-900 px-4 py-3">
                        <span className="text-sm text-stone-300">
                            {applied
                                ? `Applied ${parsedEdits.length} edit${parsedEdits.length === 1 ? '' : 's'}.`
                                : `${parsedEdits.length} edit${parsedEdits.length === 1 ? '' : 's'} ready.`}
                        </span>
                        <button
                            className="rounded bg-stone-100 px-4 py-2 text-sm font-medium text-stone-950 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400"
                            disabled={busy || applied || !canBrowse}
                            onClick={() => void applyAll()}
                            type="button"
                        >
                            {applied ? 'Applied' : busy ? 'Applying…' : 'Apply all'}
                        </button>
                    </div>
                )}
            </section>
        </main>
    );
}
