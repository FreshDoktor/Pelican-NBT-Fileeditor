<?php

namespace FreshDoktor\MinecraftNbtEditor\Providers;

use App\Filament\Server\Resources\Files\FileResource;
use FreshDoktor\MinecraftNbtEditor\Filament\Server\Pages\NbtEditor;
use Illuminate\Support\ServiceProvider;

class MinecraftNbtEditorPluginProvider extends ServiceProvider
{
    public function register(): void
    {
        // Custom pages come first, so this route is matched before the catch-all route of the file list.
        FileResource::registerCustomPages(['nbt' => NbtEditor::route('/nbt/{path}')]);
    }
}
