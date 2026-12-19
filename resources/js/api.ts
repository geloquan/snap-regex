const apiBaseUrl = import.meta.env.VITE_API_URL ?? 'http://localhost:8000';

interface LaravelVersion {
    laravel: string;
}

function isLaravelVersion(value: unknown): value is LaravelVersion {
    return typeof value === 'object' && value !== null && 'laravel' in value && typeof value.laravel === 'string';
}

export async function fetchLaravelVersion(signal?: AbortSignal): Promise<LaravelVersion> {
    const response = await fetch(new URL('/api/version', apiBaseUrl), {
        headers: { Accept: 'application/json' },
        signal,
    });

    if (!response.ok) {
        throw new Error(`Laravel API returned HTTP ${response.status}.`);
    }

    const payload: unknown = await response.json();

    if (!isLaravelVersion(payload)) {
        throw new Error('Laravel API returned an unexpected version response.');
    }

    return payload;
}
