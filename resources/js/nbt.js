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

    return {
        END, BYTE, SHORT, INT, LONG, FLOAT, DOUBLE, BYTE_ARRAY, STRING, LIST, COMPOUND, INT_ARRAY, LONG_ARRAY,
        ARRAYS,
        NbtError,
        isArray, isContainer, isInteger, isNumber,
    };
})();

if (typeof module !== 'undefined') {
    module.exports = Nbt;
}
