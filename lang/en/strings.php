<?php

return [
    // Texts of the editor, used by its script.
    'editor' => [
        'loading' => 'Loading the file…',
        'back' => 'Back to the files',
        'errors' => [
            'at_line' => ':text (line :line)',
            'load_failed' => 'The file could not be loaded. Is the node reachable? The browser console names the cause.',
            'parse_failed' => 'This is not a readable NBT file: :reason',
            'not_found' => 'The file does not exist.',
            'too_large' => 'The file is too large for the editor.',
            'unexpected' => 'Something went wrong, the browser console names the cause.',
            'not_nbt' => 'it does not start like NBT',
            'malformed_string' => 'it holds a broken string',
            'unexpected_end' => 'the file ends too early',
            'nested_too_deeply' => 'It is nested too deeply',
            'unknown_type' => 'it holds an unknown tag type (:type)',
        ],
    ],
];
