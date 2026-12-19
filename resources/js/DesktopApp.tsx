import { isTauri } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';

import { fetchLaravelVersion } from './api';

type ApiStatus = { state: 'loading' } | { state: 'ready'; version: string } | { state: 'error'; message: string };

export default function DesktopApp() {
    const [apiStatus, setApiStatus] = useState<ApiStatus>({ state: 'loading' });
    const [attempt, setAttempt] = useState(0);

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

    return (
        <main className="flex min-h-screen items-center justify-center bg-slate-950 px-6 py-12 text-slate-100">
            <section className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 p-8 shadow-2xl shadow-black/30 sm:p-10">
                <div className="mb-10 flex items-center justify-between gap-4">
                    <div>
                        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-400">Snap Regex</p>
                        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Desktop workspace</h1>
                    </div>
                    <span className="rounded-full border border-slate-700 px-3 py-1 text-xs text-slate-300">
                        {isTauri() ? 'Tauri desktop' : 'Web preview'}
                    </span>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5">
                    <div className="flex items-center justify-between gap-4">
                        <h2 className="font-medium">Laravel Rust API</h2>
                        <span
                            className={`h-2.5 w-2.5 rounded-full ${
                                apiStatus.state === 'ready'
                                    ? 'bg-emerald-400'
                                    : apiStatus.state === 'error'
                                      ? 'bg-rose-400'
                                      : 'animate-pulse bg-amber-400'
                            }`}
                            aria-label={`API ${apiStatus.state}`}
                        />
                    </div>

                    <p className="mt-3 text-sm text-slate-400" role="status" aria-live="polite">
                        {apiStatus.state === 'loading' && 'Connecting to the API…'}
                        {apiStatus.state === 'ready' && `Connected · Laravel ${apiStatus.version}`}
                        {apiStatus.state === 'error' && apiStatus.message}
                    </p>
                </div>

                {apiStatus.state === 'error' && (
                    <button
                        className="mt-5 rounded-lg bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-300"
                        onClick={() => setAttempt((previous) => previous + 1)}
                        type="button"
                    >
                        Retry connection
                    </button>
                )}
            </section>
        </main>
    );
}
