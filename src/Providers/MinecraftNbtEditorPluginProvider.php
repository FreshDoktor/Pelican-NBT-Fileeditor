<?php

namespace FreshDoktor\MinecraftNbtEditor\Providers;

use App\Enums\SubuserPermission;
use App\Enums\TablerIcon;
use App\Filament\Server\Resources\Files\FileResource;
use App\Filament\Server\Resources\Files\Pages\ListFiles;
use App\Filament\Server\Resources\Files\Pages\SearchFiles;
use App\Models\File;
use App\Models\Server;
use Filament\Actions\Action;
use Filament\Facades\Filament;
use Filament\Tables\Columns\TextColumn;
use Filament\Tables\Table;
use FreshDoktor\MinecraftNbtEditor\Filament\Server\Pages\NbtEditor;
use FreshDoktor\MinecraftNbtEditor\Services\NbtFileService;
use Illuminate\Support\ServiceProvider;
use Livewire\Component;
use Livewire\Livewire;

class MinecraftNbtEditorPluginProvider extends ServiceProvider
{
    public function register(): void
    {
        // Custom pages come first, so this route is matched before the catch-all route of the file list.
        FileResource::registerCustomPages(['nbt' => NbtEditor::route('/nbt/{path}')]);
    }

    public function boot(): void
    {
        // The file pages have no hook for file types and can't be swapped for a subclass: Livewire creates
        // them with `new`, and the default pages of a resource win over custom ones. So their finished
        // tables are changed instead, on every request of these pages. The panel runs the boot hooks of the
        // pages in the same events, those listeners have to be registered first.
        $this->app->booted(function () {
            foreach (['mount', 'hydrate'] as $event) {
                Livewire::listen($event, function (Component $component) {
                    if ($component instanceof ListFiles) {
                        $this->addEditorToTable($component->getTable(), fn (File $file) => join_paths($component->path, $file->name));
                    } elseif ($component instanceof SearchFiles) {
                        // Search results are named by their whole path.
                        $this->addEditorToTable($component->getTable(), fn (File $file) => $file->name);
                    }
                });
            }
        });
    }

    /**
     * @param  callable(File): string  $pathOf
     */
    private function addEditorToTable(Table $table, callable $pathOf): void
    {
        $service = app(NbtFileService::class);
        $server = Filament::getTenant();

        if (!$server instanceof Server) {
            return;
        }

        $opensInEditor = fn (File $file) => $file->is_file
            && $service->isNbtFile($server, $file->name)
            && user()?->can(SubuserPermission::FileReadContent, $server);

        // A clone keeps the original closure, the wrapper below replaces it on the table itself.
        $original = clone $table;

        $table->recordUrl(fn (File $file) => $opensInEditor($file)
            ? NbtEditor::getUrl(['path' => $pathOf($file)])
            : $original->getRecordUrl($file));

        $column = $table->getColumn('name');

        if ($column instanceof TextColumn) {
            $column->icon(fn (File $file) => $opensInEditor($file) ? TablerIcon::FileCode : $file->getIcon());
        }

        $table->recordActions([
            Action::make('nbt_edit')
                ->label(trans('minecraft-nbt-editor::strings.open_action'))
                ->icon(TablerIcon::FileCode)
                ->visible($opensInEditor)
                ->url(fn (File $file) => NbtEditor::getUrl(['path' => $pathOf($file)])),
            ...$table->getRecordActions(),
        ]);
    }
}
