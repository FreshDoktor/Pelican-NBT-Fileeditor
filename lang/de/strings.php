<?php

return [
    // Texte des Editors, die sein Skript nutzt.
    'editor' => [
        'loading' => 'Datei wird geladen…',
        'back' => 'Zurück zu den Dateien',
        'errors' => [
            'at_line' => ':text (Zeile :line)',
            'load_failed' => 'Die Datei konnte nicht geladen werden. Ist der Node erreichbar? Die Browser-Konsole nennt die Ursache.',
            'parse_failed' => 'Das ist keine lesbare NBT-Datei: :reason',
            'not_found' => 'Die Datei existiert nicht.',
            'too_large' => 'Die Datei ist zu groß für den Editor.',
            'unexpected' => 'Etwas ist schiefgelaufen, die Browser-Konsole nennt die Ursache.',
            'not_nbt' => 'sie beginnt nicht wie NBT',
            'malformed_string' => 'sie enthält einen kaputten String',
            'unexpected_end' => 'die Datei endet zu früh',
            'nested_too_deeply' => 'Sie ist zu tief verschachtelt',
            'unknown_type' => 'sie enthält einen unbekannten Tag-Typ (:type)',
        ],
    ],
];
