<x-filament-panels::page>
    <div x-data="nbtEditor(@js($this->getEditorConfig()))" wire:ignore class="nbt" x-on:keydown.window="onWindowKeyDown($event)" x-on:keydown.escape.window="closeMenu()">
        <style>
            .nbt { --nbt-border: rgba(127, 127, 127, 0.25); --nbt-muted: rgb(113, 113, 122); --nbt-hover: rgba(127, 127, 127, 0.1); --nbt-selected: rgba(59, 130, 246, 0.16); --nbt-surface: #fff;
                --nbt-byte: #b45309; --nbt-short: #c2410c; --nbt-int: #1d4ed8; --nbt-long: #6d28d9; --nbt-float: #0f766e; --nbt-double: #047857; --nbt-string: #15803d; --nbt-container: #a16207; --nbt-array: #be185d; }
            :is(.dark) .nbt { --nbt-surface: rgb(24, 24, 27); --nbt-selected: rgba(59, 130, 246, 0.24);
                --nbt-byte: #fbbf24; --nbt-short: #fb923c; --nbt-int: #60a5fa; --nbt-long: #a78bfa; --nbt-float: #2dd4bf; --nbt-double: #34d399; --nbt-string: #86efac; --nbt-container: #facc15; --nbt-array: #f472b6; }
            .nbt-layout { display: flex; flex-direction: column; gap: 0.75rem; }
            .nbt-row-group { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
            .nbt-spacer { flex: 1; }
            .nbt-muted { color: var(--nbt-muted); font-size: 0.8125rem; font-variant-numeric: tabular-nums; }
            .nbt-dirty { display: inline-block; width: 0.5rem; height: 0.5rem; border-radius: 9999px; background: rgb(234, 179, 8); }
            .nbt-body { display: grid; grid-template-columns: minmax(0, 1fr) 20rem; gap: 0.75rem; }
            @media (max-width: 1024px) { .nbt-body { grid-template-columns: minmax(0, 1fr); } }
            .nbt-card { border: 1px solid var(--nbt-border); border-radius: 0.75rem; padding: 0.875rem; display: flex; flex-direction: column; gap: 0.625rem; min-width: 0; }
            .nbt-warning { border-color: rgba(234, 179, 8, 0.6); background: rgba(234, 179, 8, 0.08); font-size: 0.8125rem; }
            .nbt-danger { border-color: rgba(239, 68, 68, 0.6); background: rgba(239, 68, 68, 0.08); }
            .nbt-viewport { position: relative; height: 70vh; min-height: 24rem; overflow: auto; border: 1px solid var(--nbt-border); border-radius: 0.75rem; outline: none; }
            .nbt-viewport:focus-visible { border-color: rgb(59, 130, 246); }
            .nbt-content { position: absolute; top: 0; left: 0; min-width: 100%; }
            .nbt-row { position: relative; display: flex; align-items: center; gap: 0.375rem; height: 28px; white-space: nowrap; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.8125rem; cursor: default; user-select: none; padding-right: 2rem; }
            .nbt-row:hover { background: var(--nbt-hover); }
            .nbt-row.nbt-selected { background: var(--nbt-selected); }
            .nbt-row.nbt-match .nbt-name { background: rgba(234, 179, 8, 0.3); border-radius: 0.2rem; }
            .nbt-guides { position: absolute; left: 0.75rem; top: 0; bottom: 0; background-image: repeating-linear-gradient(to right, var(--nbt-border) 0 1px, transparent 1px 1.25rem); pointer-events: none; }
            .nbt-caret, .nbt-caret-space { flex: none; width: 1.125rem; text-align: center; }
            .nbt-caret { color: var(--nbt-muted); transition: transform 0.1s; }
            .nbt-caret.nbt-open { transform: rotate(90deg); }
            .nbt-badge { flex: none; min-width: 1.75rem; padding: 0 0.25rem; border-radius: 0.25rem; text-align: center; font-size: 0.6875rem; font-weight: 700; line-height: 1.125rem; color: var(--nbt-color); background: color-mix(in srgb, var(--nbt-color) 14%, transparent); }
            .nbt-t-1 { --nbt-color: var(--nbt-byte); } .nbt-t-2 { --nbt-color: var(--nbt-short); } .nbt-t-3 { --nbt-color: var(--nbt-int); } .nbt-t-4 { --nbt-color: var(--nbt-long); }
            .nbt-t-5 { --nbt-color: var(--nbt-float); } .nbt-t-6 { --nbt-color: var(--nbt-double); } .nbt-t-8 { --nbt-color: var(--nbt-string); }
            .nbt-t-7, .nbt-t-11, .nbt-t-12 { --nbt-color: var(--nbt-array); } .nbt-t-9, .nbt-t-10 { --nbt-color: var(--nbt-container); }
            .nbt-name { font-weight: 600; }
            .nbt-index { color: var(--nbt-muted); }
            .nbt-value { max-width: 60ch; overflow: hidden; text-overflow: ellipsis; }
            .nbt-v-muted { color: var(--nbt-muted); font-style: italic; }
            .nbt-v-string { color: var(--nbt-string); }
            .nbt-v-number { color: var(--nbt-int); }
            .nbt-input { height: 22px; min-width: 12rem; padding: 0 0.25rem; border: 1px solid rgb(59, 130, 246); border-radius: 0.25rem; background: var(--nbt-surface); color: inherit; font: inherit; outline: none; user-select: text; }
            .nbt-more { position: sticky; right: 0.25rem; margin-left: auto; flex: none; width: 1.25rem; opacity: 0; color: var(--nbt-muted); font-weight: 700; }
            .nbt-row:hover .nbt-more, .nbt-selected .nbt-more { opacity: 1; }
            .nbt-side { display: flex; flex-direction: column; gap: 0.75rem; min-width: 0; }
            .nbt-side h3 { font-weight: 600; font-size: 0.875rem; }
            .nbt-field { display: flex; flex-direction: column; gap: 0.25rem; font-size: 0.8125rem; }
            .nbt-path { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.75rem; word-break: break-all; text-align: left; color: var(--nbt-muted); }
            .nbt-textarea { width: 100%; min-height: 8rem; padding: 0.5rem; border: 1px solid var(--nbt-border); border-radius: 0.5rem; background: transparent; color: inherit; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.8125rem; resize: vertical; }
            .nbt-error { color: rgb(239, 68, 68); font-size: 0.8125rem; }
            .nbt-keys { display: grid; grid-template-columns: auto 1fr; gap: 0.125rem 0.75rem; font-size: 0.75rem; color: var(--nbt-muted); }
            .nbt-keys kbd { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
            .nbt-menu { position: fixed; z-index: 50; width: 15rem; padding: 0.25rem; border: 1px solid var(--nbt-border); border-radius: 0.5rem; background: var(--nbt-surface); box-shadow: 0 10px 25px rgba(0, 0, 0, 0.25); font-size: 0.8125rem; }
            .nbt-menu button { display: flex; width: 100%; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.3rem 0.5rem; border-radius: 0.25rem; text-align: left; }
            .nbt-menu button:hover:not(:disabled) { background: var(--nbt-hover); }
            .nbt-menu button:disabled { opacity: 0.4; }
            .nbt-menu .nbt-menu-danger { color: rgb(239, 68, 68); }
            .nbt-menu-title { padding: 0.25rem 0.5rem; color: var(--nbt-muted); font-size: 0.75rem; }
            .nbt-types { display: grid; grid-template-columns: 1fr 1fr; }
            .nbt-types button { justify-content: flex-start; font-size: 0.75rem; }
            .nbt-types .nbt-badge { min-width: 1.5rem; }
            .nbt-overlay { position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.5); padding: 1rem; }
            .nbt-dialog { max-width: 48rem; width: 100%; max-height: 90vh; border-radius: 0.75rem; padding: 1.25rem; display: flex; flex-direction: column; gap: 0.875rem; background: var(--nbt-surface); }
            .nbt-dialog h2 { font-weight: 600; font-size: 1.125rem; }
            .nbt-dialog .nbt-textarea { min-height: 50vh; white-space: pre; }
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

        <div x-show="state === 'ready'" x-cloak class="nbt-layout">
            <div class="nbt-row-group">
                <x-filament::button icon="tabler-device-floppy" x-show="canSave" x-on:click="save()" x-bind:disabled="!dirty || saving">
                    <span x-text="saving ? S.saving : S.save"></span>
                </x-filament::button>
                <x-filament::button color="gray" icon="tabler-arrow-left" tag="a" x-bind:href="listUrl">
                    <span x-text="S.back"></span>
                </x-filament::button>

                <x-filament::icon-button color="gray" icon="tabler-arrow-back-up" x-show="canSave" x-on:click="undo()" x-bind:disabled="!canUndo" x-bind:title="S.undo" />
                <x-filament::icon-button color="gray" icon="tabler-arrow-forward-up" x-show="canSave" x-on:click="redo()" x-bind:disabled="!canRedo" x-bind:title="S.redo" />
                <x-filament::icon-button color="gray" icon="tabler-arrows-maximize" x-on:click="expandAll()" x-bind:title="S.expand_all" />
                <x-filament::icon-button color="gray" icon="tabler-arrows-minimize" x-on:click="collapseAll()" x-bind:title="S.collapse_all" />

                <div class="nbt-row-group" style="flex-wrap: nowrap">
                    <x-filament::input.wrapper prefix-icon="tabler-search">
                        <x-filament::input type="search" x-ref="search" x-model="query" x-bind:placeholder="S.search" x-on:input.debounce.300ms="search()" x-on:keydown.enter.prevent="nextMatch($event.shiftKey ? -1 : 1)" />
                    </x-filament::input.wrapper>
                    <x-filament::icon-button color="gray" icon="tabler-chevron-up" x-show="matchCount > 0" x-on:click="nextMatch(-1)" />
                    <x-filament::icon-button color="gray" icon="tabler-chevron-down" x-show="matchCount > 0" x-on:click="nextMatch(1)" />
                    <span class="nbt-muted" x-text="matchText()"></span>
                </div>

                <span class="nbt-spacer"></span>

                <span class="nbt-dirty" x-show="dirty" x-bind:title="S.unsaved_badge"></span>
                <span class="nbt-muted" x-text="fileName + ' · ' + formatBytes(fileSize)"></span>
                <span class="nbt-muted" x-show="!canSave" x-text="S.read_only"></span>
                <x-filament::input.wrapper>
                    <x-filament::input.select x-bind:title="S.compression" x-bind:disabled="!canSave" x-on:change="setCompression($event.target.value)">
                        <option value="gzip" x-bind:selected="compression === 'gzip'">GZip</option>
                        <option value="zlib" x-bind:selected="compression === 'zlib'">Zlib</option>
                        <option value="none" x-bind:selected="compression === 'none'" x-text="S.uncompressed"></option>
                    </x-filament::input.select>
                </x-filament::input.wrapper>
            </div>

            <div class="nbt-card nbt-warning" x-show="!offline" x-text="S.server_running"></div>

            <div class="nbt-body">
                <div class="nbt-viewport" tabindex="0" x-ref="viewport" x-on:scroll.passive="onScroll()" x-on:click="onClick($event)" x-on:contextmenu="onContextMenu($event)" x-on:keydown="onKeyDown($event)" x-on:paste="onPaste($event)">
                    <div x-ref="spacer"></div>
                    <div class="nbt-content" x-ref="content"></div>
                </div>

                <aside class="nbt-side">
                    <template x-if="detail">
                        <div class="nbt-card">
                            <h3 x-text="detail.typeName"></h3>
                            <button type="button" class="nbt-path" x-text="detail.path" x-bind:title="S.copy_path" x-on:click="copyPath()"></button>

                            <label class="nbt-field" x-show="detail.hasName">
                                <span x-text="S.name"></span>
                                <x-filament::input.wrapper>
                                    <x-filament::input type="text" spellcheck="false" x-model="detail.name" x-bind:disabled="!canSave" x-on:change="panelName()" />
                                </x-filament::input.wrapper>
                            </label>

                            <label class="nbt-field" x-show="detail.canConvert && canSave">
                                <span x-text="S.type"></span>
                                <x-filament::input.wrapper>
                                    <x-filament::input.select x-on:change="panelType($event.target.value)">
                                        <template x-for="item in numberTypes" :key="item.type">
                                            <option :value="item.type" :selected="item.type === detail.type" x-text="item.label"></option>
                                        </template>
                                    </x-filament::input.select>
                                </x-filament::input.wrapper>
                            </label>

                            <label class="nbt-field" x-show="detail.hasValue">
                                <span x-text="S.value"></span>
                                <textarea class="nbt-textarea" x-show="detail.multiline" spellcheck="false" x-ref="panelValue" x-model="detail.value" x-bind:readonly="!canSave" x-on:change="panelValue()"></textarea>
                                <x-filament::input.wrapper x-show="!detail.multiline">
                                    <x-filament::input type="text" spellcheck="false" x-model="detail.value" x-bind:disabled="!canSave" x-on:change="panelValue()" />
                                </x-filament::input.wrapper>
                            </label>

                            <span class="nbt-muted" x-show="detail.summary" x-text="detail.summary"></span>
                            <span class="nbt-error" x-show="detail.error" x-text="detail.error"></span>

                            <div x-show="detail.canSnbt && canSave">
                                <x-filament::button size="sm" color="gray" icon="tabler-code" x-on:click="panelSnbt()">
                                    <span x-text="S.edit_snbt"></span>
                                </x-filament::button>
                            </div>
                        </div>
                    </template>

                    <div class="nbt-card">
                        <h3 x-text="S.shortcuts"></h3>
                        <div class="nbt-keys">
                            <template x-for="[keys, text] in S.shortcut_list" :key="keys">
                                <div style="display: contents">
                                    <kbd x-text="keys"></kbd>
                                    <span x-text="text"></span>
                                </div>
                            </template>
                        </div>
                    </div>
                </aside>
            </div>
        </div>

        <div class="nbt-menu" x-show="menu" x-cloak x-on:click.outside="closeMenu()" x-bind:style="menu && { left: menu.x + 'px', top: menu.y + 'px' }">
            <template x-for="(item, index) in menu?.items ?? []" :key="index">
                <div>
                    <template x-if="item.types">
                        <div>
                            <div class="nbt-menu-title" x-text="item.label"></div>
                            <div class="nbt-types">
                                <template x-for="choice in item.types" :key="choice.type">
                                    <button type="button" x-on:click="runMenuItem(choice)">
                                        <span class="nbt-badge" x-bind:class="'nbt-t-' + choice.type" x-text="choice.badge"></span>
                                        <span x-text="choice.label"></span>
                                    </button>
                                </template>
                            </div>
                        </div>
                    </template>
                    <template x-if="!item.types">
                        <button type="button" x-bind:class="item.danger && 'nbt-menu-danger'" x-bind:disabled="!!item.disabled" x-on:click="runMenuItem(item)">
                            <span x-text="item.label"></span>
                            <span class="nbt-muted" x-text="item.hint"></span>
                        </button>
                    </template>
                </div>
            </template>
        </div>

        <div class="nbt-overlay" x-show="snbt" x-cloak>
            <template x-if="snbt">
                <div class="nbt-dialog">
                    <h2 x-text="S.edit_snbt"></h2>
                    <textarea class="nbt-textarea" spellcheck="false" x-model="snbt.text"></textarea>
                    <span class="nbt-error" x-show="snbt.error" x-text="snbt.error"></span>
                    <div class="nbt-row-group" style="justify-content: flex-end">
                        <x-filament::button color="gray" x-on:click="snbt = null">
                            <span x-text="S.cancel"></span>
                        </x-filament::button>
                        <x-filament::button x-on:click="applySnbt()">
                            <span x-text="S.apply"></span>
                        </x-filament::button>
                    </div>
                </div>
            </template>
        </div>

        <div class="nbt-overlay" x-show="conflict" x-cloak>
            <div class="nbt-dialog" style="max-width: 32rem">
                <h2 x-text="S.conflict_title"></h2>
                <span class="nbt-muted" x-text="S.conflict_body"></span>
                <div class="nbt-row-group" style="justify-content: flex-end">
                    <x-filament::button color="gray" x-on:click="conflict = false">
                        <span x-text="S.cancel"></span>
                    </x-filament::button>
                    <x-filament::button color="danger" x-on:click="save(true)">
                        <span x-text="S.overwrite"></span>
                    </x-filament::button>
                </div>
            </div>
        </div>
    </div>

    @script
    <script>
        {!! $this->getEditorSource() !!}
    </script>
    @endscript
</x-filament-panels::page>
