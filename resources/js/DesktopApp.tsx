import {isTauri} from '@tauri-apps/api/core';
import {getCurrentWebview} from '@tauri-apps/api/webview';
import {getCurrentWindow, LogicalSize} from '@tauri-apps/api/window';
import {openUrl} from '@tauri-apps/plugin-opener';
import {ask, open} from '@tauri-apps/plugin-dialog';
import {useEffect, useMemo, useRef, useState} from 'react';
import {Diff, type FileData, Hunk, parseDiff} from 'react-diff-view';
import 'react-diff-view/style/index.css';
import {fetchLaravelVersion} from './api';
import {applyEdits, type Edit, errorMessage, parseEdits, previewEdits} from './edits';
import {PRE_PROMPT} from './prePrompt';
import {defaultSettings, loadSettings, saveSettings, type Settings} from './settings';

type ApiStatus = { state: 'loading' } | { state: 'ready'; version: string } | { state: 'error'; message: string };

const label = 'text-[13px] font-medium text-stone-400';
const repositoryUrl = 'https://github.com/geloquan/snap-regex';
const licenseUrl = `${repositoryUrl}/blob/main/LICENSE.md`;

type ErrorLog = { id: number; message: string; time: Date };

const errorLogsKey = 'errorLogs';
const maxStoredErrorLogs = 100;

function loadErrorLogs(): { logs: ErrorLog[]; unread: number } {
  try {
    const saved = JSON.parse(localStorage.getItem(errorLogsKey) ?? 'null') as {
      logs: { id: number; message: string; time: string }[];
      unread: number;
    } | null;
    if (!saved) return {logs: [], unread: 0};
    return {
      logs: saved.logs.map((log) => ({...log, time: new Date(log.time)})),
      unread: saved.unread,
    };
  } catch {
    return {logs: [], unread: 0};
  }
}

type FeedbackIconKind = 'copy' | 'paste' | 'success' | 'failed';

function FeedbackIcon({kind, className = 'h-4 w-4'}: { kind: FeedbackIconKind; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      {kind === 'success' && <path d="M20 6 9 17l-5-5"/>}
      {kind === 'failed' && <path d="M18 6 6 18M6 6l12 12"/>}
      {kind === 'copy' && (
        <>
          <rect height="13" rx="2" width="13" x="9" y="9"/>
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
        </>
      )}
      {kind === 'paste' && (
        <>
          <rect height="4" rx="1" width="8" x="8" y="2"/>
          <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>
        </>
      )}
    </svg>
  );
}

function feedbackClass(status: 'idle' | 'copied' | 'pasted' | 'failed') {
  if (status === 'copied' || status === 'pasted') return '!border-emerald-500 !text-emerald-400 snap-pop';
  if (status === 'failed') return '!border-rose-500 !text-rose-400 snap-shake';
  return '';
}

function openExternalUrl(url: string, desktop: boolean) {
  if (desktop) {
    void openUrl(url).catch((error: unknown) => {
      console.error('Could not open external link.', error);
    });
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

function CopyButton({
                      value,
                      className,
                      label: idleLabel = 'Copy',
                    }: {
  value: string;
  className: string;
  label?: string;
}) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copy = () => {
    void navigator.clipboard.writeText(value).then(
      () => setStatus('copied'),
      () => setStatus('failed'),
    );
    window.setTimeout(() => setStatus('idle'), 1500);
  };

  return (
    <button
      aria-live="polite"
      className={`${className} inline-flex items-center justify-center gap-1.5 transition-colors ${feedbackClass(status)}`}
      disabled={value === ''}
      onClick={copy}
      type="button"
    >
      <FeedbackIcon
        className="h-3.5 w-3.5"
        kind={status === 'copied' ? 'success' : status === 'failed' ? 'failed' : 'copy'}
      />
      {status === 'copied' ? 'Copied' : status === 'failed' ? 'Copy failed' : idleLabel}
    </button>
  );
}

function DisplayModeSelect({
                             mode,
                             onChange,
                           }: {
  mode: Settings['displayMode'];
  onChange: (mode: Settings['displayMode']) => void;
}) {
  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">Display mode</span>
      <select
        aria-label="Display mode"
        className="cursor-pointer appearance-none rounded border border-stone-700 bg-stone-950 py-1.5 pl-3 pr-8 text-xs text-stone-200 hover:bg-stone-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400"
        onChange={(event) => onChange(event.target.value as Settings['displayMode'])}
        value={mode}
      >
        <option className="bg-stone-950 text-stone-200" value="full">Full</option>
        <option className="bg-stone-950 text-stone-200" value="pocket">Pocket</option>
        <option className="bg-stone-950 text-stone-200" value="brutal">Brutal</option>
      </select>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 h-3 w-3 text-stone-500"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        viewBox="0 0 24 24"
      >
        <path d="m6 9 6 6 6-6"/>
      </svg>
    </label>
  );
}

// Turns identical removed/added lines back into unchanged context lines.
function mergeRun(removed: string[], added: string[]): string[] {
  const key = (line: string) => line.slice(1).replace(/\r$/, '');
  const context = (line: string) => ` ${line.slice(1)}`;

  let start = 0;
  while (start < removed.length && start < added.length && key(removed[start]) === key(added[start])) start++;
  let end = 0;
  while (
    end < removed.length - start &&
    end < added.length - start &&
    key(removed[removed.length - 1 - end]) === key(added[added.length - 1 - end])
  ) end++;

  const before = removed.slice(start, removed.length - end);
  const after = added.slice(start, added.length - end);
  const middle: string[] = [];
  let i = 0;
  let j = 0;

  // Skip the comparison for very large blocks to keep the UI responsive.
  if (before.length * after.length <= 4_000_000) {
    const table = Array.from({length: before.length + 1}, () => new Uint32Array(after.length + 1));
    for (let a = before.length - 1; a >= 0; a--) {
      for (let b = after.length - 1; b >= 0; b--) {
        table[a][b] = key(before[a]) === key(after[b])
          ? table[a + 1][b + 1] + 1
          : Math.max(table[a + 1][b], table[a][b + 1]);
      }
    }
    while (i < before.length && j < after.length) {
      if (key(before[i]) === key(after[j])) {
        middle.push(context(after[j]));
        i++;
        j++;
      } else if (table[i + 1][j] >= table[i][j + 1]) {
        middle.push(before[i++]);
      } else {
        middle.push(after[j++]);
      }
    }
  }

  return [
    ...added.slice(0, start).map(context),
    ...middle,
    ...before.slice(i),
    ...after.slice(j),
    ...added.slice(added.length - end).map(context),
  ];
}

// Splits a hunk so that only changes and 3 lines around them remain.
function toHunks(body: string[], oldLine: number, newLine: number): string[] {
  const keep = body.map(() => false);
  body.forEach((line, index) => {
    if (line.startsWith(' ')) return;
    for (let k = Math.max(0, index - 3); k <= Math.min(body.length - 1, index + 3); k++) keep[k] = true;
  });

  const result: string[] = [];
  let segment: string[] = [];
  let oldStart = oldLine;
  let newStart = newLine;
  const flush = () => {
    if (segment.length === 0) return;
    const oldCount = segment.filter((line) => !line.startsWith('+')).length;
    const newCount = segment.filter((line) => !line.startsWith('-')).length;
    result.push(
      `@@ -${oldCount ? oldStart : oldStart - 1},${oldCount} +${newCount ? newStart : newStart - 1},${newCount} @@`,
      ...segment,
    );
    segment = [];
  };

  body.forEach((line, index) => {
    if (keep[index]) {
      if (segment.length === 0) {
        oldStart = oldLine;
        newStart = newLine;
      }
      segment.push(line);
    } else {
      flush();
    }
    if (!line.startsWith('+')) oldLine++;
    if (!line.startsWith('-')) newLine++;
  });
  flush();
  return result;
}

function compactDiff(diffText: string): string {
  const lines = diffText.split('\n');
  const result: string[] = [];

  for (let index = 0; index < lines.length; index++) {
    const header = lines[index].match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (!header) {
      result.push(lines[index]);
      continue;
    }

    let oldLeft = Number(header[2] ?? 1);
    let newLeft = Number(header[4] ?? 1);
    const oldStart = Number(header[1]) + (oldLeft === 0 ? 1 : 0);
    const newStart = Number(header[3]) + (newLeft === 0 ? 1 : 0);
    const body: string[] = [];
    let removed: string[] = [];
    let added: string[] = [];
    const flush = () => {
      body.push(...mergeRun(removed, added));
      removed = [];
      added = [];
    };

    while (index + 1 < lines.length && (oldLeft > 0 || newLeft > 0 || lines[index + 1].startsWith('\\'))) {
      const line = lines[++index];
      if (line.startsWith('\\')) continue;
      if (line.startsWith('-')) {
        removed.push(line);
        oldLeft--;
      } else if (line.startsWith('+')) {
        added.push(line);
        newLeft--;
      } else {
        flush();
        body.push(line || ' ');
        oldLeft--;
        newLeft--;
      }
    }
    flush();
    result.push(...toHunks(body, oldStart, newStart));
  }

  return result.join('\n');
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
  return {added, removed};
}

function DiffFile({file, viewType}: { file: FileData; viewType: 'split' | 'unified' }) {
  const [open, setOpen] = useState(true);
  const {added, removed} = countChanges(file);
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
            {(hunks) => hunks.map((hunk) => <Hunk key={hunk.content} hunk={hunk}/>)}
          </Diff>
        </div>
      )}
    </div>
  );
}

function DiffSection({diffText, secondary}: { diffText: string; secondary: string }) {
  const [viewType, setViewType] = useState<'split' | 'unified'>('unified');
  const files = useMemo<FileData[]>(() => {
    if (diffText.trim() === '') return [];
    try {
      return parseDiff(compactDiff(diffText), {nearbySequences: 'zip'});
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
  const [apiStatus, setApiStatus] = useState<ApiStatus>({state: 'loading'});
  const [attempt, setAttempt] = useState(0);
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [storedErrors] = useState(loadErrorLogs);
  const [errorLogs, setErrorLogs] = useState<ErrorLog[]>(storedErrors.logs);
  const [readCount, setReadCount] = useState(storedErrors.logs.length - storedErrors.unread);
  const [showErrorLogs, setShowErrorLogs] = useState(false);
  const nextLogId = useRef((storedErrors.logs[storedErrors.logs.length - 1]?.id ?? -1) + 1);
  const unreadErrors = Math.max(0, errorLogs.length - readCount);

  useEffect(() => {
    try {
      localStorage.setItem(errorLogsKey, JSON.stringify({
        logs: errorLogs.slice(-maxStoredErrorLogs),
        unread: Math.min(unreadErrors, maxStoredErrorLogs),
      }));
    } catch (caught) {
      console.error('Could not save the error logs.', caught);
    }
  }, [errorLogs, unreadErrors]);
  const setError = (message: string | null) => {
    if (message === null) return;
    setErrorLogs((previous) => [...previous, {id: nextLogId.current++, message, time: new Date()}]);
  };

  useEffect(() => {
    if (showErrorLogs) setReadCount(errorLogs.length);
  }, [showErrorLogs, errorLogs.length]);
  const [dragging, setDragging] = useState(false);
  const [output, setOutput] = useState('');
  const [parsedEdits, setParsedEdits] = useState<Edit[]>([]);
  const [summary, setSummary] = useState<{ text: string; target: string; expected: number; applicable: number } | null>(null);
  const [applied, setApplied] = useState(false);
  const [appliedCount, setAppliedCount] = useState<number | null>(null);
  const [showPrePrompt, setShowPrePrompt] = useState(false);
  const [showTechStack, setShowTechStack] = useState(false);
  const [pasteStatus, setPasteStatus] = useState<'idle' | 'pasted' | 'failed'>('idle');
  const jobController = useRef<AbortController | null>(null);
  const [autoProceed, setAutoProceed] = useState(() => localStorage.getItem('autoProceedOnPaste') === 'true');
  const [pasteTick, setPasteTick] = useState(0);
  const pastedRef = useRef(false);
  const brutalRef = useRef(false);

  const desktop = isTauri();
  const pocket = settings.displayMode !== 'full';
  const brutal = settings.displayMode === 'brutal';
  brutalRef.current = brutal;
  const canBrowse = desktop && settings.fsAccess === 'granted';
  const canProceed =
    !busy &&
    (!desktop || settings.fsAccess === 'granted') &&
    settings.target.trim() !== '' &&
    settings.text.trim() !== '';
  const previewCurrent =
    summary !== null && summary.text === settings.text && summary.target === settings.target;

  const update = (patch: Partial<Settings>) => setSettings((previous) => ({...previous, ...patch}));

  const requestAccess = async () => {
    try {
      const granted = await ask(
        'Snap Regex uses the project root you choose to process edits. Dragging or selecting a folder only provides its path; it does not upload file contents. Allow project access?',
        {title: 'Project access', kind: 'info', okLabel: 'Allow', cancelLabel: 'Not now'},
      );
      update({fsAccess: granted ? 'granted' : 'denied'});
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not request project access.');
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
            setError('Drop one project root at a time.');
            return;
          }
          setError(null);
          setOutput('');
          update({target: payload.paths[0]});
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

  const browse = async () => {
    setError(null);
    try {
      const picked = await open({directory: true, multiple: false});
      if (typeof picked === 'string') {
        update({target: picked});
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
    setParsedEdits([]);
    setSummary(null);
    setAppliedCount(null);
    const expected = settings.text.match(/^[ \t]*FIND:\s*```/gm)?.length ?? 0;
    const isFindReplace = (edit: Edit) => !edit.create && !edit.delete;
    let applicable = 0;
    try {
      const target = settings.target.trim();
      const edits = parseEdits(settings.text);
      try {
        const {output: returned} = await previewEdits(target, edits, controller.signal);
        applicable = edits.filter(isFindReplace).length;
        setParsedEdits(edits);
        setApplied(false);
        setOutput(returned);
      } catch (failure) {
        // Try the edits one by one, on top of those that already work, to count the applicable ones.
        const accepted: Edit[] = [];
        for (const edit of edits) {
          try {
            await previewEdits(target, [...accepted, edit], controller.signal);
            accepted.push(edit);
          } catch {
            // This edit cannot be applied.
          }
        }
        applicable = accepted.filter(isFindReplace).length;
        throw failure;
      }
    } catch (caught) {
      if (!controller.signal.aborted) {
        setError(errorMessage(caught, 'The request failed.'));
      }
    } finally {
      if (!controller.signal.aborted) {
        setSummary({text: settings.text, target: settings.target, expected, applicable});
      }
      setBusy(false);
    }
  };

  useEffect(() => {
    if (pasteTick > 0 && autoProceed) void proceed();
  }, [pasteTick]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyAll = async () => {
    if (!previewCurrent || parsedEdits.length === 0 || !canBrowse) return;
    setBusy(true);
    setError(null);
    try {
      const {output: returned} = await applyEdits(
        settings.target.trim(),
        parsedEdits,
        new AbortController().signal,
      );
      setOutput(returned);
      setApplied(true);
      setAppliedCount(parsedEdits.length);
    } catch (caught) {
      setError(errorMessage(caught, 'Could not apply edits.'));
    } finally {
      setBusy(false);
    }
  };

  const clearText = () => {
    update({text: ''});
    setError(null);
    setOutput('');
    setParsedEdits([]);
    setApplied(false);
  };

  // Reset shortly after a successful apply, unless the inputs changed in the meantime.
  useEffect(() => {
    if (!applied || !previewCurrent) return;
    const timer = window.setTimeout(() => {
      clearText();
      setSummary(null);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [applied, previewCurrent]); // eslint-disable-line react-hooks/exhaustive-deps

  const pasteResponse = async () => {
    try {
      const value = await navigator.clipboard.readText();
      if (value === '') {
        setError('Clipboard is empty.');
        return;
      }
      update({text: value});
      setPasteTick((previous) => previous + 1);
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

    setApiStatus({state: 'loading'});
    void fetchLaravelVersion(controller.signal)
      .then(({laravel}) => setApiStatus({state: 'ready', version: laravel}))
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
    if (!desktop || !loaded) return;
    const appWindow = getCurrentWindow();
    let cancelled = false;
    const configureSize = async () => {
      try {
        // Lift the previous limits first so they cannot conflict with the new ones.
        await appWindow.setMaxSize(undefined);
        await appWindow.setMinSize(new LogicalSize(windowMinWidth, windowMinHeight));
        if (cancelled) return;

        const maximized = await appWindow.isMaximized();
        if (settings.displayMode === 'full') {
          if (maximized) return;
          // Grow to the minimum, but keep a window that is already larger.
          const scale = await appWindow.scaleFactor();
          const current = (await appWindow.innerSize()).toLogical(scale);
          if (cancelled) return;
          await appWindow.setSize(new LogicalSize(
            Math.max(current.width, windowMinWidth),
            Math.max(current.height, windowMinHeight),
          ));
          return;
        }

        if (maximized) await appWindow.unmaximize();
        if (cancelled) return;
        const size = brutal
          ? new LogicalSize(640, 520)
          : new LogicalSize(windowMinWidth, windowMinHeight);
        await appWindow.setSize(size);
        if (brutal && !cancelled) await appWindow.setMaxSize(size);
      } catch (caught: unknown) {
        console.error('Could not update the window size.', caught);
      }
    };
    void configureSize();
    return () => {
      cancelled = true;
    };
  }, [brutal, desktop, loaded, settings.displayMode, windowMinHeight, windowMinWidth]);

  useEffect(() => {
    if (!desktop) return;
    const appWindow = getCurrentWindow();
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void appWindow
      .onCloseRequested(async (event) => {
        if (!brutalRef.current) return;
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
  }, [desktop]);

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
  }, [brutal, desktop, settings.alwaysOnTop]);

  return (
    <main
      className={`relative flex min-h-screen flex-col bg-stone-950 text-stone-200 ${
        brutal ? 'px-4 py-4' : 'px-6 py-6'
      }`}
    >
      <style>{`
        @keyframes snap-pop { 0% { transform: scale(1); } 40% { transform: scale(1.05); } 100% { transform: scale(1); } }
        @keyframes snap-shake { 0%, 100% { transform: translateX(0); } 20%, 60% { transform: translateX(-4px); } 40%, 80% { transform: translateX(4px); } }
        .snap-pop { animation: snap-pop 220ms ease-out; }
        .snap-shake { animation: snap-shake 300ms ease-in-out; }
        @keyframes snap-bump { 0% { transform: scale(1); } 35% { transform: scale(1.7); } 65% { transform: scale(0.9); } 100% { transform: scale(1); } }
        .snap-bump { animation: snap-bump 400ms cubic-bezier(0.34, 1.56, 0.64, 1); }
        @media (prefers-reduced-motion: reduce) { .snap-pop, .snap-shake, .snap-bump { animation: none; } }
      `}</style>
      {dragging && (
        <div
          className="pointer-events-none absolute inset-4 z-10 flex items-center justify-center rounded border border-dashed border-orange-500 bg-stone-950/90 text-sm text-orange-300">
          Drop to set the target path
        </div>
      )}
      {showErrorLogs && (
        <>
          <button
            aria-label="Close error logs"
            className="fixed inset-0 z-30 cursor-default bg-stone-950/30"
            onClick={() => setShowErrorLogs(false)}
            tabIndex={-1}
            type="button"
          />
          <aside
            id="error-logs"
            className="fixed inset-y-0 right-0 z-40 flex w-80 max-w-[85%] flex-col gap-3 border-l border-stone-700 bg-stone-900/70 px-4 py-4 text-xs text-stone-300 shadow-2xl backdrop-blur-md"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-mono text-sm font-medium text-stone-200">
                Error logs · {errorLogs.length}
              </h2>
              <div className="flex items-center gap-2">
                <button
                  className={`${secondary} px-2 py-1 text-xs`}
                  disabled={errorLogs.length === 0}
                  onClick={() => {
                    setErrorLogs([]);
                    setReadCount(0);
                  }}
                  type="button"
                >
                  Clear logs
                </button>
                <button
                  className={`${secondary} px-2 py-1 text-xs`}
                  onClick={() => setShowErrorLogs(false)}
                  type="button"
                >
                  Close
                </button>
              </div>
            </div>
            {errorLogs.length === 0 ? (
              <p className="text-stone-500">No errors logged.</p>
            ) : (
              <ul className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
                {[...errorLogs].reverse().map((log) => (
                  <li className="rounded border border-stone-800 bg-stone-950/60 px-3 py-2" key={log.id}>
                    <div className="font-mono text-[11px] text-stone-500">
                      {log.time.toLocaleTimeString()}
                    </div>
                    <div className="mt-1 break-words text-rose-400">{log.message}</div>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </>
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
                            {desktop ? 'desktop' : 'web preview'}
                        </span>
            <button
              aria-controls="error-logs"
              aria-expanded={showErrorLogs}
              className={`${secondary} inline-flex items-center gap-1.5 !px-2 !py-1 text-xs`}
              onClick={() => setShowErrorLogs(true)}
              type="button"
            >
              Errors
              {unreadErrors > 0 && (
                <span
                  aria-label={`${unreadErrors} unread error${unreadErrors === 1 ? '' : 's'}`}
                  className="snap-bump inline-block rounded-full bg-rose-500 px-1.5 font-mono text-[11px] leading-4 tabular-nums text-stone-950"
                  key={unreadErrors}
                >
                  {unreadErrors}
                </span>
              )}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <DisplayModeSelect
              mode={settings.displayMode}
              onChange={(displayMode) => update({displayMode})}
            />
            <details className="relative">
              <summary className={`${secondary} cursor-pointer list-none !px-2 !py-1.5 text-xs`}>Settings</summary>
              <div className="absolute right-0 z-50 mt-1 w-56 rounded border border-stone-700 bg-stone-900 p-3 shadow-2xl">
                <label className="flex cursor-pointer items-center gap-2 text-xs text-stone-200">
                  <input
                    checked={autoProceed}
                    className="accent-orange-500"
                    onChange={(event) => {
                      setAutoProceed(event.target.checked);
                      localStorage.setItem('autoProceedOnPaste', String(event.target.checked));
                    }}
                    type="checkbox"
                  />
                  Auto proceed on paste
                </label>
              </div>
            </details>
            {brutal && (
              <button
                aria-label="Always on top"
                aria-pressed={settings.alwaysOnTop}
                className={`${secondary} !px-2 !py-1.5 ${settings.alwaysOnTop ? 'border-orange-500 text-orange-400' : ''}`}
                onClick={() => update({alwaysOnTop: !settings.alwaysOnTop})}
                title={settings.alwaysOnTop ? 'Always on top: on' : 'Always on top: off'}
                type="button"
              >
                <svg
                  aria-hidden="true"
                  className="h-4 w-4"
                  fill={settings.alwaysOnTop ? 'currentColor' : 'none'}
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  viewBox="0 0 24 24"
                >
                  <path d="M12 17v5"/>
                  <path
                    d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>
                </svg>
              </button>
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

        {showTechStack && (
          <div
            className="fixed inset-0 z-20 bg-stone-950/30"
            onClick={(event) => {
              if (!(event.target as HTMLElement).closest('a')) setShowTechStack(false);
            }}
          >
            <aside
              id="tech-stack"
              className="fixed inset-y-0 left-0 z-20 w-72 max-w-[85%] overflow-y-auto border-r border-stone-700 bg-stone-900/70 px-4 py-4 text-xs text-stone-300 shadow-2xl backdrop-blur-md"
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
              <dl className="mt-3 grid gap-x-4 gap-y-1">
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
          </div>
        )}

        {!pocket && desktop && settings.fsAccess !== 'granted' && (
          <div
            className="flex items-center justify-between gap-4 rounded border border-stone-800 border-l-2 border-l-orange-500 bg-stone-900 px-4 py-3 text-sm text-stone-300">
                        <span>
                            {settings.fsAccess === 'denied'
                              ? 'Project access is off. Allow it to browse for a project root.'
                              : 'Allow project access to choose a project root.'}
                        </span>
            <button className={secondary} onClick={() => void requestAccess()} type="button">
              Allow project access
            </button>
          </div>
        )}

        {!brutal && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <label className={label} htmlFor="pre-prompt">
                Pre-prompt
              </label>
              <div className="flex items-center gap-2">
                <CopyButton className={`${secondary} px-2 py-1 text-xs`} value={PRE_PROMPT}/>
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

        {brutal && (
          <CopyButton
            className={`${secondary} flex min-h-10 w-full items-center justify-center`}
            label="Copy pre-prompt"
            value={PRE_PROMPT}
          />
        )}

        <div
          className={`flex flex-col gap-3 rounded border border-dashed p-3 ${
            dragging ? 'border-orange-500 bg-orange-500/10' : 'border-stone-700 bg-stone-900/40'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <label className={label} htmlFor="target">
              Project root
            </label>
            <span className={`flex items-center gap-2 text-xs ${dragging ? 'text-orange-300' : 'text-stone-500'}`}>
              <svg
                aria-hidden="true"
                fill="none"
                height="14"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1.75"
                viewBox="0 0 16 16"
                width="14"
              >
                <path d="M8 2v7M5 6.5 8 9.5l3-3M2.5 10.5v2a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-2"/>
              </svg>
              {dragging
                ? 'Release to set the target'
                : canBrowse
                  ? 'Drag a project root here, or browse'
                  : desktop
                    ? 'Allow project access to drop or browse'
                    : 'Type a path'}
            </span>
          </div>
          <div className="flex gap-2">
            <input
              id="target"
              className={`${field} min-w-0 flex-1 px-3 py-2 font-mono text-sm`}
              disabled={desktop && !canBrowse}
              onChange={(event) => update({target: event.target.value})}
              placeholder={
                canBrowse || !desktop
                  ? 'Type or paste the project root path…'
                  : 'Allow project access to choose a path'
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
                  onClick={() => void browse()}
                  type="button"
                >
                  Browse project root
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
              aria-live="polite"
              className={`${secondary} flex min-h-12 items-center justify-center gap-2 transition-colors ${feedbackClass(pasteStatus)}`}
              onClick={() => void pasteResponse()}
              type="button"
            >
              <FeedbackIcon
                kind={pasteStatus === 'pasted' ? 'success' : pasteStatus === 'failed' ? 'failed' : 'paste'}
              />
              {pasteStatus === 'pasted'
                ? `Pasted · ${lines} line${lines === 1 ? '' : 's'}`
                : pasteStatus === 'failed'
                  ? 'Paste failed'
                  : settings.text === ''
                    ? 'Paste'
                    : `Paste again · ${lines} line${lines === 1 ? '' : 's'}`}
            </button>
          ) : (
            <textarea
              id="text"
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              autoFocus
              className={`${field} min-h-80 flex-1 resize-y overflow-auto whitespace-pre p-4 font-mono text-sm leading-relaxed`}
              onChange={(event) => {
                update({text: event.target.value});
                if (pastedRef.current) {
                  pastedRef.current = false;
                  setPasteTick((previous) => previous + 1);
                }
              }}
              onPaste={() => {
                pastedRef.current = true;
                window.setTimeout(() => (pastedRef.current = false), 0);
              }}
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

        <div className="flex items-center justify-end gap-4">
          {appliedCount !== null && settings.text === '' && (
            <div
              className="snap-pop mr-auto flex items-center gap-3 rounded border-2 border-emerald-500 bg-emerald-500/15 px-4 py-2 font-mono text-emerald-300"
              role="status"
            >
              <FeedbackIcon className="h-6 w-6" kind="success"/>
              <span className="text-sm font-medium">
                Applied successfully · {appliedCount} edit{appliedCount === 1 ? '' : 's'}
              </span>
            </div>
          )}
          {summary && summary.text === settings.text && summary.target === settings.target && (
            <div
              className={`snap-pop mr-auto flex items-center gap-3 rounded border-2 px-4 py-2 font-mono ${
                summary.applicable < summary.expected
                  ? 'border-rose-500 bg-rose-500/15 text-rose-300'
                  : 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
              }`}
              role="status"
            >
              <FeedbackIcon className="h-6 w-6" kind={summary.applicable < summary.expected ? 'failed' : 'success'}/>
              <span className="text-2xl font-bold tabular-nums">
                {summary.applicable}/{summary.expected}
              </span>
              <span className="text-sm font-medium">
                find/replace applicable
                {summary.applicable < summary.expected && (
                  <span className="block text-xs">{summary.expected - summary.applicable} cannot be applied</span>
                )}
              </span>
            </div>
          )}
          <div className={`flex shrink-0 items-center gap-2 ${brutal ? 'justify-end' : ''}`}>
            {previewCurrent && parsedEdits.length > 0 && (
              <button
                className="rounded bg-stone-100 px-4 py-2 text-sm font-medium text-stone-950 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400"
                disabled={busy || applied || !canBrowse}
                onClick={() => void applyAll()}
                type="button"
              >
                {applied ? 'Applied' : busy ? 'Applying…' : `Apply all (${parsedEdits.length})`}
              </button>
            )}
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

        {!brutal && <DiffSection diffText={previewCurrent ? output : ''} secondary={secondary}/>}
      </section>
    </main>
  );
}
