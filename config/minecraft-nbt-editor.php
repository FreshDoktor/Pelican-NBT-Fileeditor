<?php

return [
    // File extensions opened in the editor on every server.
    'extensions' => ['nbt', 'schem', 'schematic', 'litematic'],

    // File extensions opened in the editor on Minecraft Java servers only, other games use them for their own formats.
    'minecraft_extensions' => ['dat', 'dat_old'],

    // Largest file (in MB) the editor opens. The browser holds it in memory, the panel never does.
    'max_file_size_mb' => env('NBT_EDITOR_MAX_FILE_SIZE_MB', 32),
];
