# Minecraft NBT Editor

A plugin for the [Pelican Panel](https://pelican.dev) that opens NBT files right from the file manager and edits them in a tree view, similar to [NBTExplorer](https://github.com/jaquadro/NBTExplorer).

## Features

- **Part of the file manager**: A click on an NBT file opens the editor, in the search results as well
- **Tree view**: Colored tag types, array entries as rows of their own, stays fast with hundreds of thousands of tags
- **Editing**: Values, names, adding, deleting, duplicating and moving tags, changing number types, undo and redo
- **SNBT**: Edit any tag as text, copy and paste tags between files
- **Search**: Names and values of the whole file, matches are unfolded one after the other
- **Nothing gets lost**: Files keep their compression (GZip, Zlib or none), the order of their tags and the type of empty lists; a file that is saved unchanged has the same content, down to the byte
- **Safe saving**: The new file is uploaded next to the old one and swapped in, so a broken connection can't leave a half written file; files that changed since you opened them aren't overwritten without asking
- **Light on the panel**: The browser reads and writes NBT itself and exchanges the file straight with the node
- **Multilingual**: English and German

## Requirements

- Pelican Panel with plugin support
- A current browser (Chrome/Edge 80+, Firefox 113+, Safari 16.4+)

## Installation

Import `minecraft-nbt-editor.zip` in the admin area of the panel under _Plugins_, then install and enable the plugin there. Or copy the plugin into the `plugins` folder of your panel, the folder has to be named like the plugin id.

## Usage

Open the file manager of a server and click an NBT file. The menu of the row has _Open in NBT editor_ as well.

| Files | Opened on |
| --- | --- |
| `.nbt`, `.schem`, `.schematic`, `.litematic` | Every server |
| `.dat`, `.dat_old` | Minecraft Java servers: the egg needs the `minecraft` tag (not `proxy` or `bedrock`), or `nbt_editor` in its features |

The lists can be changed in `config/minecraft-nbt-editor.php`. Files larger than 32 MB are refused, raise the limit with `NBT_EDITOR_MAX_FILE_SIZE_MB` in the `.env` of the panel if needed.

Click a row to select it and work on it in the panel next to the tree, or double click a name or value to change it in place. Right click a row for everything else. The keyboard shortcuts are listed next to the tree.

### Permissions

| Permission | Allows |
| --- | --- |
| `file.read-content` | Opening files |
| `file.update` and `file.create` | Saving files; without them the editor opens read only |

Opening and saving files is listed in the activity log of the server, like in the file manager.

### The file can't be loaded

The browser fetches files from the node like the uploads of the file manager do, so the node has to allow the panel's address (`remote` in the Wings config, or `allowed_origins`). The browser console names the cause.

## Development

`resources/js/nbt.js` holds the NBT and SNBT code, its tests need Node.js only:

```bash
node --test tests/js/nbt.test.js
```

`NBT_SAMPLES=<folder>` also runs every `*.nbt` file below that folder through them.
