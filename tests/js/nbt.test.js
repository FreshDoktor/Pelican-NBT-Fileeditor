// Run with: node --test tests/js
const assert = require('node:assert/strict');
const { test } = require('node:test');
const Nbt = require('../../resources/js/nbt.js');

function sample() {
    const tag = (type, name, value, extra = {}) => ({ type, name, value, ...extra });

    return {
        trailing: new Uint8Array(0),
        root: tag(Nbt.COMPOUND, 'root', [
            tag(Nbt.BYTE, 'byte', -1),
            tag(Nbt.SHORT, 'short', -32768),
            tag(Nbt.INT, 'int', 2147483647),
            tag(Nbt.LONG, 'long', -(2n ** 63n)),
            tag(Nbt.FLOAT, 'float', Math.fround(0.1)),
            tag(Nbt.DOUBLE, 'double', -0),
            tag(Nbt.STRING, 'string', 'plain \u0000 äöü €uro 😀'),
            tag(Nbt.BYTE_ARRAY, 'bytes', Int8Array.of(-128, 0, 127)),
            tag(Nbt.INT_ARRAY, 'ints', Int32Array.of(-1, 1)),
            tag(Nbt.LONG_ARRAY, 'longs', BigInt64Array.of(-1n, 2n ** 62n)),
            tag(Nbt.LIST, 'empty list keeps its type', [], { elementType: Nbt.STRING }),
            tag(Nbt.LIST, 'list', [tag(Nbt.COMPOUND, null, [tag(Nbt.INT, 'x', 1)])], { elementType: Nbt.COMPOUND }),
            tag(Nbt.COMPOUND, 'nested', [tag(Nbt.COMPOUND, 'deeper', [])]),
        ]),
    };
}

test('binary roundtrip keeps every byte', () => {
    const bytes = Nbt.write(sample());

    assert.deepEqual(Nbt.write(Nbt.read(bytes)), bytes);
    assert.deepEqual(Nbt.read(bytes).root, sample().root);
});

test('modified UTF-8 like Java writes it', () => {
    const bytes = Nbt.write({ root: { type: Nbt.COMPOUND, name: '\u0000😀', value: [] } });

    assert.deepEqual([...bytes.slice(3, 11)], [0xc0, 0x80, 0xed, 0xa0, 0xbd, 0xed, 0xb8, 0x80]);
});

test('trailing bytes survive', () => {
    const bytes = new Uint8Array([...Nbt.write(sample()), 1, 2, 3]);

    assert.deepEqual(Nbt.write(Nbt.read(bytes)), bytes);
});

test('refuses a list that claims more elements than the file has', () => {
    assert.throws(() => Nbt.read(new Uint8Array([9, 0, 0, 1, 0x7f, 0xff, 0xff, 0xff])), Nbt.NbtError);
});
