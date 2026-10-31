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

    return {
        END, BYTE, SHORT, INT, LONG, FLOAT, DOUBLE, BYTE_ARRAY, STRING, LIST, COMPOUND, INT_ARRAY, LONG_ARRAY,
        ARRAYS,
        NbtError,
        isArray, isContainer, isInteger, isNumber,
        read,
    };
})();

if (typeof module !== 'undefined') {
    module.exports = Nbt;
}
