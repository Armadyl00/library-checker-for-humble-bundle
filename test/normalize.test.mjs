import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = fs.readFileSync('lib/normalize.js', 'utf8');
const normalizeTitle = new vm.Script(`${source}\nnormalizeTitle;`).runInNewContext({});

test('normalizes trademarks, punctuation, accents, and whitespace', () => {
  assert.equal(normalizeTitle("DOOM™: The Dark Ages"), "doom the dark ages");
  assert.equal(normalizeTitle('  Café   &   Sanctuary®  '), 'cafe and sanctuary');
  assert.equal(normalizeTitle("Sid Meier's Civilization® VI"), 'sid meiers civilization vi');
});

test('preserves edition and remaster distinctions while matching equivalent spellings', () => {
  for (const suffix of ['Remastered', 'Complete Edition', 'Definitive Edition', 'Deluxe Edition', 'GOTY']) {
    assert.notEqual(normalizeTitle('Game ' + suffix), normalizeTitle('Game'));
  }
  assert.equal(normalizeTitle('Game - GOTY'), normalizeTitle('Game: Game of the Year Edition'));
  assert.equal(normalizeTitle("Death Stranding Director's Cut"), normalizeTitle('Death Stranding Director’s Cut'));
  assert.notEqual(normalizeTitle('Death Stranding Director’s Cut'), normalizeTitle('Death Stranding'));
});
