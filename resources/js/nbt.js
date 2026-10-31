/**
 * Reads and writes NBT, the binary format of Minecraft Java Edition, and SNBT, its text form.
 *
 * A tag is a plain object: { type, name, value }. Lists and compounds keep their tags in `value`, a list
 * also knows the type of its elements in `elementType`, even when it is empty. Longs are BigInts, the
 * three array types are typed arrays. Nothing is normalized, so a file that is read and written again
 * comes out with the same bytes.
 */
const Nbt = (() => {
    const END = 0, BYTE = 1, SHORT = 2, INT = 3, LONG = 4, FLOAT = 5, DOUBLE = 6;
    const BYTE_ARRAY = 7, STRING = 8, LIST = 9, COMPOUND = 10, INT_ARRAY = 11, LONG_ARRAY = 12;

    // Deeper files are refused by Minecraft as well.
    const MAX_DEPTH = 512;

    const ARRAYS = {
        [BYTE_ARRAY]: { array: Int8Array, element: BYTE, size: 1, prefix: 'B' },
        [INT_ARRAY]: { array: Int32Array, element: INT, size: 4, prefix: 'I' },
        [LONG_ARRAY]: { array: BigInt64Array, element: LONG, size: 8, prefix: 'L' },
    };

    const RANGES = {
        [BYTE]: [-128, 127],
        [SHORT]: [-32768, 32767],
        [INT]: [-2147483648, 2147483647],
    };

    const MIN_LONG = -(2n ** 63n);
    const MAX_LONG = 2n ** 63n - 1n;

    /** The code is the key of its text in the language files, params fill in that text. */
    class NbtError extends Error {
        constructor(code, params = {}) {
            super(code);
            this.params = params;
        }
    }

    const isContainer = (type) => type === LIST || type === COMPOUND;
    const isArray = (type) => type in ARRAYS;
    const isInteger = (type) => type >= BYTE && type <= LONG;
    const isNumber = (type) => type >= BYTE && type <= DOUBLE;

    /** Java's "modified UTF-8": zero takes two bytes, characters outside the BMP are two surrogates of three bytes each. */
    function decodeString(bytes, start, end) {
        let result = '';
        let chunk = [];

        for (let i = start; i < end;) {
            const first = bytes[i++];

            if (first < 0x80) {
                chunk.push(first);
            } else if ((first & 0xe0) === 0xc0) {
                if (i >= end || (bytes[i] & 0xc0) !== 0x80) {
                    throw new NbtError('malformed_string');
                }

                chunk.push(((first & 0x1f) << 6) | (bytes[i++] & 0x3f));
            } else if ((first & 0xf0) === 0xe0) {
                if (i + 1 >= end || (bytes[i] & 0xc0) !== 0x80 || (bytes[i + 1] & 0xc0) !== 0x80) {
                    throw new NbtError('malformed_string');
                }

                chunk.push(((first & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
            } else {
                throw new NbtError('malformed_string');
            }

            if (chunk.length >= 4096) {
                result += String.fromCharCode(...chunk);
                chunk = [];
            }
        }

        return result + String.fromCharCode(...chunk);
    }

    function encodeString(text) {
        const bytes = [];

        for (let i = 0; i < text.length; i++) {
            const code = text.charCodeAt(i);

            if (code >= 0x01 && code <= 0x7f) {
                bytes.push(code);
            } else if (code <= 0x7ff) {
                bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
            } else {
                bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
            }
        }

        return bytes;
    }

    class Reader {
        constructor(bytes) {
            this.bytes = bytes;
            this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            this.position = 0;
        }

        take(length) {
            const start = this.position;

            if (length < 0 || start + length > this.bytes.length) {
                throw new NbtError('unexpected_end');
            }

            this.position += length;

            return start;
        }

        byte() { return this.view.getInt8(this.take(1)); }
        short() { return this.view.getInt16(this.take(2)); }
        int() { return this.view.getInt32(this.take(4)); }
        long() { return this.view.getBigInt64(this.take(8)); }
        float() { return this.view.getFloat32(this.take(4)); }
        double() { return this.view.getFloat64(this.take(8)); }

        string() {
            const length = this.view.getUint16(this.take(2));
            const start = this.take(length);

            return decodeString(this.bytes, start, start + length);
        }

        array(type) {
            const { array, size } = ARRAYS[type];
            const length = this.int();
            const start = this.take(length * size);
            const values = new array(length);

            for (let i = 0; i < length; i++) {
                const offset = start + i * size;

                values[i] = size === 1 ? this.view.getInt8(offset)
                    : size === 4 ? this.view.getInt32(offset)
                    : this.view.getBigInt64(offset);
            }

            return values;
        }

        payload(tag, depth) {
            if (depth > MAX_DEPTH) {
                throw new NbtError('nested_too_deeply');
            }

            switch (tag.type) {
                case BYTE: tag.value = this.byte(); break;
                case SHORT: tag.value = this.short(); break;
                case INT: tag.value = this.int(); break;
                case LONG: tag.value = this.long(); break;
                case FLOAT: tag.value = this.float(); break;
                case DOUBLE: tag.value = this.double(); break;
                case STRING: tag.value = this.string(); break;
                case BYTE_ARRAY: case INT_ARRAY: case LONG_ARRAY: tag.value = this.array(tag.type); break;
                case LIST: this.list(tag, depth); break;
                case COMPOUND: this.compound(tag, depth); break;
                default: throw new NbtError('unknown_type', { type: tag.type });
            }

            return tag;
        }

        list(tag, depth) {
            tag.elementType = this.byte();

            const length = this.int();

            if (length > 0 && (tag.elementType === END || tag.elementType > LONG_ARRAY || tag.elementType < END)) {
                throw new NbtError('unknown_type', { type: tag.elementType });
            }

            // Even the smallest element takes a byte, which keeps a broken length from reserving memory.
            if (length > this.bytes.length - this.position) {
                throw new NbtError('unexpected_end');
            }

            tag.value = [];

            for (let i = 0; i < length; i++) {
                tag.value.push(this.payload({ type: tag.elementType, name: null }, depth + 1));
            }
        }

        compound(tag, depth) {
            tag.value = [];

            for (;;) {
                const type = this.byte();

                if (type === END) {
                    return;
                }

                tag.value.push(this.payload({ type, name: this.string() }, depth + 1));
            }
        }
    }

    class Writer {
        constructor(capacity = 4096) {
            this.bytes = new Uint8Array(capacity);
            this.view = new DataView(this.bytes.buffer);
            this.position = 0;
        }

        reserve(length) {
            if (this.position + length > this.bytes.length) {
                const grown = new Uint8Array(Math.max(this.bytes.length * 2, this.position + length));

                grown.set(this.bytes);
                this.bytes = grown;
                this.view = new DataView(grown.buffer);
            }

            const start = this.position;

            this.position += length;

            return start;
        }

        // reserve() may swap the buffer, so it has to run before the view is read.
        byte(value) { const at = this.reserve(1); this.view.setInt8(at, value); }
        short(value) { const at = this.reserve(2); this.view.setInt16(at, value); }
        int(value) { const at = this.reserve(4); this.view.setInt32(at, value); }
        long(value) { const at = this.reserve(8); this.view.setBigInt64(at, value); }
        float(value) { const at = this.reserve(4); this.view.setFloat32(at, value); }
        double(value) { const at = this.reserve(8); this.view.setFloat64(at, value); }

        string(text) {
            const encoded = encodeString(text);

            if (encoded.length > 65535) {
                throw new NbtError('string_too_long');
            }

            this.short(encoded.length);

            const start = this.reserve(encoded.length);

            this.bytes.set(encoded, start);
        }

        array(type, values) {
            const { size } = ARRAYS[type];

            this.int(values.length);

            const start = this.reserve(values.length * size);

            for (let i = 0; i < values.length; i++) {
                const offset = start + i * size;

                if (size === 1) {
                    this.view.setInt8(offset, values[i]);
                } else if (size === 4) {
                    this.view.setInt32(offset, values[i]);
                } else {
                    this.view.setBigInt64(offset, values[i]);
                }
            }
        }

        payload(tag) {
            switch (tag.type) {
                case BYTE: this.byte(tag.value); break;
                case SHORT: this.short(tag.value); break;
                case INT: this.int(tag.value); break;
                case LONG: this.long(tag.value); break;
                case FLOAT: this.float(tag.value); break;
                case DOUBLE: this.double(tag.value); break;
                case STRING: this.string(tag.value); break;
                case BYTE_ARRAY: case INT_ARRAY: case LONG_ARRAY: this.array(tag.type, tag.value); break;
                case LIST:
                    this.byte(tag.elementType);
                    this.int(tag.value.length);
                    tag.value.forEach((element) => this.payload(element));
                    break;
                case COMPOUND:
                    tag.value.forEach((child) => {
                        this.byte(child.type);
                        this.string(child.name);
                        this.payload(child);
                    });
                    this.byte(END);
                    break;
                default: throw new NbtError('unknown_type', { type: tag.type });
            }
        }

        finish() {
            return this.bytes.slice(0, this.position);
        }
    }

    /**
     * @param {Uint8Array} bytes uncompressed NBT
     * @returns {{ root: object, trailing: Uint8Array }}
     */
    function read(bytes) {
        const reader = new Reader(bytes);

        try {
            const type = reader.byte();

            // Every file Minecraft writes has a compound at its root, a few tools write a list.
            if (!isContainer(type)) {
                throw new NbtError('not_nbt');
            }

            const root = reader.payload({ type, name: reader.string() }, 0);

            return { root, trailing: bytes.slice(reader.position) };
        } catch (error) {
            // Reading past the end of the file surfaces as a RangeError from the DataView.
            throw error instanceof RangeError ? new NbtError('unexpected_end') : error;
        }
    }

    /**
     * @param {{ root: object, trailing?: Uint8Array }} document
     * @returns {Uint8Array} uncompressed NBT
     */
    function write({ root, trailing }) {
        const writer = new Writer();

        writer.byte(root.type);
        writer.string(root.name ?? '');
        writer.payload(root);

        if (trailing?.length) {
            const start = writer.reserve(trailing.length);

            writer.bytes.set(trailing, start);
        }

        return writer.finish();
    }

    function detectCompression(bytes) {
        if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
            return 'gzip';
        }

        if ((bytes[0] & 0x0f) === 8 && ((bytes[0] << 8) | bytes[1]) % 31 === 0) {
            return 'zlib';
        }

        return 'none';
    }

    const STREAM_FORMATS = { gzip: 'gzip', zlib: 'deflate' };

    async function pipe(bytes, stream) {
        const piped = new Blob([bytes]).stream().pipeThrough(stream);

        return new Uint8Array(await new Response(piped).arrayBuffer());
    }

    /** @returns {Promise<{ root: object, trailing: Uint8Array, compression: string }>} */
    async function parse(bytes) {
        const compression = detectCompression(bytes);
        let raw = bytes;

        if (compression !== 'none') {
            try {
                raw = await pipe(bytes, new DecompressionStream(STREAM_FORMATS[compression]));
            } catch {
                throw new NbtError('not_nbt');
            }
        }

        return { ...read(raw), compression };
    }

    /** @returns {Promise<Uint8Array>} the file, compressed like it was before */
    async function serialize(document) {
        const raw = write(document);

        return document.compression === 'none' ? raw : pipe(raw, new CompressionStream(STREAM_FORMATS[document.compression]));
    }

    /** The shortest text that reads back as the same float, 0.1 instead of 0.10000000149011612. */
    function formatFloat(value) {
        if (!Number.isFinite(value)) {
            return String(value);
        }

        for (let precision = 1; precision < 10; precision++) {
            const text = value.toPrecision(precision);

            if (Math.fround(Number(text)) === value) {
                return String(Number(text));
            }
        }

        return String(value);
    }

    function formatDouble(value) {
        return Object.is(value, -0) ? '-0' : String(value);
    }

    function formatNumber(type, value) {
        if (type === FLOAT) {
            return Object.is(value, -0) ? '-0' : formatFloat(value);
        }

        return type === DOUBLE ? formatDouble(value) : String(value);
    }

    /**
     * Turns text into the value of a number tag.
     *
     * @throws {NbtError} when the text is no number of this type or doesn't fit
     */
    function parseNumber(type, text) {
        const trimmed = text.trim();

        if (type === LONG) {
            if (!/^[-+]?\d+$/.test(trimmed)) {
                throw new NbtError('not_whole_number');
            }

            const value = BigInt(trimmed);

            if (value < MIN_LONG || value > MAX_LONG) {
                throw new NbtError('out_of_range', { min: MIN_LONG, max: MAX_LONG });
            }

            return value;
        }

        if (isInteger(type)) {
            if (!/^[-+]?\d+$/.test(trimmed)) {
                throw new NbtError('not_whole_number');
            }

            const value = Number(trimmed);
            const [min, max] = RANGES[type];

            if (value < min || value > max) {
                throw new NbtError('out_of_range', { min, max });
            }

            return value;
        }

        if (!/^[-+]?(\d+\.?\d*([eE][-+]?\d+)?|\.\d+([eE][-+]?\d+)?|Infinity|NaN)$/.test(trimmed)) {
            throw new NbtError('not_a_number');
        }

        const value = Number(trimmed);

        return type === FLOAT ? Math.fround(value) : value;
    }

    const SUFFIXES = { [BYTE]: 'b', [SHORT]: 's', [LONG]: 'L', [FLOAT]: 'f', [DOUBLE]: 'd' };

    const quote = (text) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}"`;

    const formatKey = (name) => (/^[A-Za-z0-9._+-]+$/.test(name) ? name : quote(name));

    /** @param {number} [indent] spaces per level, everything on one line without it */
    function stringify(tag, indent = 0, level = 0) {
        const pad = indent ? ' '.repeat(indent * (level + 1)) : '';
        const close = indent ? ' '.repeat(indent * level) : '';
        const lineBreak = indent ? '\n' : '';
        const join = (items, open, end) => (items.length ? `${open}${lineBreak}${items.map((item) => pad + item).join(`,${lineBreak}`)}${lineBreak}${close}${end}` : open + end);

        if (tag.type === COMPOUND) {
            return join(tag.value.map((child) => `${formatKey(child.name)}:${indent ? ' ' : ''}${stringify(child, indent, level + 1)}`), '{', '}');
        }

        if (tag.type === LIST) {
            return join(tag.value.map((element) => stringify(element, indent, level + 1)), '[', ']');
        }

        if (isArray(tag.type)) {
            const { element, prefix } = ARRAYS[tag.type];
            const suffix = SUFFIXES[element] ?? '';

            return `[${prefix};${Array.from(tag.value, (value) => `${value}${suffix}`).join(',')}]`;
        }

        if (tag.type === STRING) {
            return quote(tag.value);
        }

        return `${formatNumber(tag.type, tag.value)}${SUFFIXES[tag.type] ?? ''}`;
    }

    class SnbtParser {
        constructor(text) {
            this.text = text;
            this.position = 0;
        }

        fail(code, params = {}) {
            throw new NbtError(code, { ...params, line: this.text.slice(0, this.position).split('\n').length });
        }

        skip() {
            while (/\s/.test(this.text[this.position] ?? '')) {
                this.position++;
            }
        }

        peek() {
            this.skip();

            return this.text[this.position];
        }

        expect(character) {
            if (this.peek() !== character) {
                this.fail('expected', { what: character });
            }

            this.position++;
        }

        document() {
            const tag = this.value();

            if (this.peek() !== undefined) {
                this.fail('trailing_text');
            }

            return tag;
        }

        value(depth = 0) {
            if (depth > MAX_DEPTH) {
                this.fail('nested_too_deeply');
            }

            const next = this.peek();

            if (next === '{') {
                return this.compound(depth);
            }

            if (next === '[') {
                return this.text.slice(this.position + 1).match(/^\s*[BIL]\s*;/) ? this.array() : this.list(depth);
            }

            if (next === '"' || next === "'") {
                return { type: STRING, name: null, value: this.quoted() };
            }

            return this.scalar();
        }

        compound(depth) {
            const tag = { type: COMPOUND, name: null, value: [] };

            this.expect('{');

            while (this.peek() !== '}') {
                const quoted = this.peek() === '"' || this.peek() === "'";
                const name = quoted ? this.quoted() : this.word();

                if (name === '') {
                    this.fail('expected_name');
                }

                this.expect(':');
                tag.value.push({ ...this.value(depth + 1), name });

                if (this.peek() !== ',') {
                    break;
                }

                this.position++;
            }

            this.expect('}');

            return tag;
        }

        list(depth) {
            const tag = { type: LIST, name: null, value: [], elementType: END };

            this.expect('[');

            while (this.peek() !== ']') {
                const element = this.value(depth + 1);

                if (tag.value.length && element.type !== tag.elementType) {
                    this.fail('mixed_list');
                }

                tag.elementType = element.type;
                tag.value.push(element);

                if (this.peek() !== ',') {
                    break;
                }

                this.position++;
            }

            this.expect(']');

            return tag;
        }

        array() {
            this.expect('[');

            const prefix = this.peek();
            const type = Number(Object.keys(ARRAYS).find((key) => ARRAYS[key].prefix === prefix));
            const { array, element } = ARRAYS[type];
            const values = [];

            this.position++;
            this.expect(';');

            while (this.peek() !== ']') {
                const word = this.word().replace(/[bslBSL]$/, '');

                if (word === '') {
                    this.fail('expected_number');
                }

                try {
                    values.push(parseNumber(element, word));
                } catch (error) {
                    this.fail(error.message, error.params);
                }

                if (this.peek() !== ',') {
                    break;
                }

                this.position++;
            }

            this.expect(']');

            return { type, name: null, value: array.from(values) };
        }

        quoted() {
            const quoteCharacter = this.text[this.position++];
            let result = '';

            for (;;) {
                const character = this.text[this.position++];

                if (character === undefined) {
                    this.fail('unterminated_string');
                }

                if (character === quoteCharacter) {
                    return result;
                }

                if (character === '\\') {
                    const escaped = this.text[this.position++];

                    result += { n: '\n', r: '\r', t: '\t' }[escaped] ?? escaped;
                } else {
                    result += character;
                }
            }
        }

        word() {
            this.skip();

            const start = this.position;

            while (/[A-Za-z0-9._+-]/.test(this.text[this.position] ?? '')) {
                this.position++;
            }

            return this.text.slice(start, this.position);
        }

        scalar() {
            const word = this.word();

            if (word === '') {
                this.fail('expected_value');
            }

            if (word === 'true' || word === 'false') {
                return { type: BYTE, name: null, value: word === 'true' ? 1 : 0 };
            }

            const match = word.match(/^([-+]?(?:\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?|Infinity|NaN))([bBsSlLfFdD]?)$/);

            if (!match) {
                return { type: STRING, name: null, value: word };
            }

            const [, number, suffix] = match;
            const decimal = /[.eEIN]/.test(number);
            const type = { b: BYTE, s: SHORT, l: LONG, f: FLOAT, d: DOUBLE }[suffix.toLowerCase()] ?? (decimal ? DOUBLE : INT);

            if (decimal && isInteger(type)) {
                return { type: STRING, name: null, value: word };
            }

            try {
                return { type, name: null, value: parseNumber(type, number) };
            } catch (error) {
                this.fail(error.message, error.params);
            }
        }
    }

    /**
     * @param {string} text
     * @returns {object} a tag without a name
     * @throws {NbtError}
     */
    function parseSnbt(text) {
        return new SnbtParser(text).document();
    }

    /** A value of a new tag of this type. */
    function createTag(type, name = null, elementType = END) {
        const tag = { type, name };

        if (type === LIST) {
            return { ...tag, value: [], elementType };
        }

        if (type === COMPOUND) {
            return { ...tag, value: [] };
        }

        if (isArray(type)) {
            return { ...tag, value: new ARRAYS[type].array(0) };
        }

        if (type === STRING) {
            return { ...tag, value: '' };
        }

        return { ...tag, value: type === LONG ? 0n : 0 };
    }

    function clone(tag) {
        const copy = { ...tag };

        if (isContainer(tag.type)) {
            copy.value = tag.value.map(clone);
        } else if (isArray(tag.type)) {
            copy.value = tag.value.slice();
        }

        return copy;
    }

    return {
        END, BYTE, SHORT, INT, LONG, FLOAT, DOUBLE, BYTE_ARRAY, STRING, LIST, COMPOUND, INT_ARRAY, LONG_ARRAY,
        ARRAYS,
        NbtError,
        isArray, isContainer, isInteger, isNumber,
        read, write, parse, serialize, detectCompression,
        formatNumber, parseNumber,
        stringify, parseSnbt,
        createTag, clone,
    };
})();

if (typeof module !== 'undefined') {
    module.exports = Nbt;
}
