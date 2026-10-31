// Run with: node --test tests/js
// NBT_SAMPLES=<folder> also runs every *.nbt file below that folder through the codec.
const assert = require('node:assert/strict');
const { readdirSync, readFileSync, statSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { gzipSync, deflateSync, gunzipSync } = require('node:zlib');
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

// SNBT has no way to say which type an empty list holds, everything else has to come back.
function emptyListsUntyped(tag) {
    if (Nbt.isContainer(tag.type)) {
        tag.value.forEach(emptyListsUntyped);
    }

    if (tag.type === Nbt.LIST && tag.value.length === 0) {
        tag.elementType = Nbt.END;
    }

    return tag;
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

for (const [compression, compress] of [['gzip', gzipSync], ['zlib', deflateSync], ['none', (bytes) => bytes]]) {
    test(`keeps ${compression} compression`, async () => {
        const raw = Nbt.write(sample());
        const document = await Nbt.parse(new Uint8Array(compress(raw)));

        assert.equal(document.compression, compression);

        const parsed = await Nbt.parse(await Nbt.serialize(document));

        assert.equal(parsed.compression, compression);
        assert.deepEqual(Nbt.write(parsed), raw);
    });
}

test('refuses files that are no NBT', async () => {
    for (const bytes of [[], [0x7b, 0x7d], [10], [10, 0, 0, 1], [10, 0, 0, 7, 0, 1, 97, 0x7f, 0xff, 0xff, 0xff], [0x1f, 0x8b, 8, 0, 0, 0]]) {
        await assert.rejects(Nbt.parse(new Uint8Array(bytes)), Nbt.NbtError, `bytes ${bytes}`);
    }
});

test('refuses a list that claims more elements than the file has', () => {
    assert.throws(() => Nbt.read(new Uint8Array([9, 0, 0, 1, 0x7f, 0xff, 0xff, 0xff])), Nbt.NbtError);
});

test('SNBT roundtrip keeps types and values', () => {
    const expected = emptyListsUntyped(sample().root).value;

    for (const indent of [0, 2]) {
        assert.deepEqual(Nbt.parseSnbt(Nbt.stringify(sample().root, indent)).value, expected);
    }
});

test('SNBT syntax', () => {
    const parsed = Nbt.parseSnbt(`{ a: 1b, 'quo"ted': "x\\ny", flag: true, word: minecraft:stone, list: [1s, 2s], ints: [I; 1, 2], f: 1.5f, d: 2.5, l: 5L }`.replace('minecraft:stone', '"minecraft:stone"'));
    const byName = Object.fromEntries(parsed.value.map((tag) => [tag.name, tag]));

    assert.equal(byName.a.type, Nbt.BYTE);
    assert.equal(byName['quo"ted'].value, 'x\ny');
    assert.equal(byName.flag.value, 1);
    assert.equal(byName.list.elementType, Nbt.SHORT);
    assert.deepEqual(byName.ints.value, Int32Array.of(1, 2));
    assert.equal(byName.f.type, Nbt.FLOAT);
    assert.equal(byName.d.type, Nbt.DOUBLE);
    assert.equal(byName.l.value, 5n);

    for (const broken of ['{a:1', '[1, "x"]', '{a 1}', '{a:1} x', '[B; 1000]', '200b']) {
        assert.throws(() => Nbt.parseSnbt(broken), Nbt.NbtError, broken);
    }
});

test('numbers are validated and floats shown short', () => {
    assert.equal(Nbt.formatNumber(Nbt.FLOAT, Math.fround(0.1)), '0.1');
    assert.equal(Nbt.formatNumber(Nbt.FLOAT, Math.fround(1234567.9)), '1234567.9');
    assert.equal(Nbt.formatNumber(Nbt.DOUBLE, 0.1), '0.1');
    assert.equal(Nbt.parseNumber(Nbt.LONG, '9223372036854775807'), 2n ** 63n - 1n);
    assert.throws(() => Nbt.parseNumber(Nbt.LONG, '9223372036854775808'), Nbt.NbtError);
    assert.throws(() => Nbt.parseNumber(Nbt.BYTE, '128'), Nbt.NbtError);
    assert.throws(() => Nbt.parseNumber(Nbt.INT, '1.5'), Nbt.NbtError);
    assert.throws(() => Nbt.parseNumber(Nbt.DOUBLE, 'abc'), Nbt.NbtError);
    assert.equal(Nbt.parseNumber(Nbt.DOUBLE, '1e3'), 1000);
});

test('clone is independent', () => {
    const { root } = sample();
    const copy = Nbt.clone(root);

    copy.value[0].value = 5;
    copy.value[7].value[0] = 5;

    assert.equal(root.value[0].value, -1);
    assert.equal(root.value[7].value[0], -128);
});

function* walk(folder) {
    for (const entry of readdirSync(folder)) {
        const path = join(folder, entry);

        if (statSync(path).isDirectory()) {
            yield* walk(path);
        } else if (entry.endsWith('.nbt')) {
            yield path;
        }
    }
}

test('real files', { skip: !process.env.NBT_SAMPLES }, async () => {
    let count = 0;

    for (const path of walk(process.env.NBT_SAMPLES)) {
        const file = new Uint8Array(readFileSync(path));
        const document = await Nbt.parse(file);
        const raw = file[0] === 0x1f ? new Uint8Array(gunzipSync(file)) : file;

        assert.deepEqual(Buffer.from(Nbt.write(document)), Buffer.from(raw), path);
        assert.deepEqual(Buffer.from(Nbt.write(await Nbt.parse(await Nbt.serialize(document)))), Buffer.from(raw), path);

        const reparsed = Nbt.parseSnbt(Nbt.stringify(document.root));

        assert.deepEqual(reparsed.value, emptyListsUntyped(Nbt.clone(document.root)).value, path);
        count++;
    }

    assert.ok(count > 0);
    console.log(`${count} files`);
});
