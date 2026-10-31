<?php

namespace FreshDoktor\MinecraftNbtEditor;

use Filament\Contracts\Plugin;
use Filament\Panel;

class MinecraftNbtEditorPlugin implements Plugin
{
    public function getId(): string
    {
        return 'minecraft-nbt-editor';
    }

    public function register(Panel $panel): void {}

    public function boot(Panel $panel): void {}
}
