// The tree of the NBT editor page. Runs inside @script of the page, right after nbt.js, so $wire is the page.
//
// The document stays out of Alpine, its reactive proxies would crawl through every tag: Alpine only knows
// the toolbar and the panels. The rows are drawn by hand, and only those in view, so a file with a hundred
// thousand tags opens as fast as a small one. Everything from a file reaches the page as textContent.

function translate(text, values = {}) {
    return Object.entries(values).reduce((result, [key, value]) => result.replaceAll(':' + key, value), text ?? '');
}

Alpine.data('nbtEditor', (config) => {
    const S = config.strings;

    let document_ = null;

    function errorText(error) {
        if (!(error instanceof Nbt.NbtError)) {
            console.error('[nbt-editor]', error);

            return S.errors.unexpected;
        }

        const text = translate(S.errors[error.message], error.params);

        return error.params.line ? translate(S.errors.at_line, { text, line: error.params.line }) : text;
    }
    return {
        S,
        state: 'loading', // loading, ready, error
        errorMessage: '',
        fileName: config.fileName,
        listUrl: config.listUrl,
        canSave: false,

        async init() {
            try {
                const file = await $wire.openFile();

                if (file.error) {
                    this.errorMessage = S.errors[file.error];
                    this.state = 'error';

                    return;
                }

                const response = await fetch(file.url);

                if (!response.ok) {
                    throw new Error(`Download failed with status ${response.status}`);
                }

                document_ = await Nbt.parse(new Uint8Array(await response.arrayBuffer()));

                this.state = 'ready';
            } catch (error) {
                this.errorMessage = error instanceof Nbt.NbtError ? translate(S.errors.parse_failed, { reason: errorText(error) }) : S.errors.load_failed;
                this.state = 'error';

                if (!(error instanceof Nbt.NbtError)) {
                    console.error('[nbt-editor]', error);
                }
            }
        },
    };
});
