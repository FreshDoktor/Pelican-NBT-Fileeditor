<x-filament-panels::page>
    <div x-data="nbtEditor(@js($this->getEditorConfig()))" wire:ignore class="nbt">
        <style>
            .nbt { --nbt-border: rgba(127, 127, 127, 0.25); --nbt-muted: rgb(113, 113, 122); --nbt-hover: rgba(127, 127, 127, 0.1); --nbt-selected: rgba(59, 130, 246, 0.16); --nbt-surface: #fff;
                --nbt-byte: #b45309; --nbt-short: #c2410c; --nbt-int: #1d4ed8; --nbt-long: #6d28d9; --nbt-float: #0f766e; --nbt-double: #047857; --nbt-string: #15803d; --nbt-container: #a16207; --nbt-array: #be185d; }
            :is(.dark) .nbt { --nbt-surface: rgb(24, 24, 27); --nbt-selected: rgba(59, 130, 246, 0.24);
                --nbt-byte: #fbbf24; --nbt-short: #fb923c; --nbt-int: #60a5fa; --nbt-long: #a78bfa; --nbt-float: #2dd4bf; --nbt-double: #34d399; --nbt-string: #86efac; --nbt-container: #facc15; --nbt-array: #f472b6; }
            .nbt-row-group { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
            .nbt-muted { color: var(--nbt-muted); font-size: 0.8125rem; font-variant-numeric: tabular-nums; }
            .nbt-card { border: 1px solid var(--nbt-border); border-radius: 0.75rem; padding: 0.875rem; display: flex; flex-direction: column; gap: 0.625rem; min-width: 0; }
            .nbt-danger { border-color: rgba(239, 68, 68, 0.6); background: rgba(239, 68, 68, 0.08); }
        </style>

        <div x-show="state === 'loading'" class="nbt-row-group nbt-muted">
            <x-filament::loading-indicator class="h-5 w-5" />
            <span x-text="S.loading"></span>
        </div>

        <div x-show="state === 'error'" x-cloak class="nbt-card nbt-danger">
            <span x-text="errorMessage"></span>
            <div>
                <x-filament::button color="gray" icon="tabler-arrow-left" tag="a" x-bind:href="listUrl">
                    <span x-text="S.back"></span>
                </x-filament::button>
            </div>
        </div>
    </div>

    @script
    <script>
        {!! $this->getEditorSource() !!}
    </script>
    @endscript
</x-filament-panels::page>
