// node --test src/**/*.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cardSubtitle, fileActions, orderLink, saveAllTargets, videoFileName, whatsappHref } from './order-model.ts';
import type { OrderFile } from './order-view.ts';

const file = (over: Partial<OrderFile> = {}): OrderFile => ({ label: 'Clipe 1', original: 'https://o', focus: 'https://f', removed: false, cover: null, ...over });

test('both files: vertical first, then original, with the exact copy', () => {
  assert.deepEqual(fileActions(file()), [
    { kind: 'focus', title: 'Baixar vertical · Modo Foco', caption: 'Segue a bola. Pronto para Stories e Reels.', href: 'https://f' },
    { kind: 'original', title: 'Baixar original', caption: 'Horizontal, como foi gravado.', href: 'https://o' },
  ]);
});

test('no focus file: only the original', () => assert.deepEqual((fileActions(file({ focus: null })) as { kind: string }[]).map((a) => a.kind), ['original']));

test('no original file: only the vertical', () => assert.deepEqual((fileActions(file({ original: null })) as { kind: string }[]).map((a) => a.kind), ['focus']));

test('removed or empty: unavailable', () => {
  assert.equal(fileActions(file({ removed: true })), 'unavailable');
  assert.equal(fileActions(file({ original: null, focus: null })), 'unavailable');
});

test('a game clip shows the game; a single clip shows nothing', () => {
  assert.equal(cardSubtitle('Jogo 2 · Bull x GPF', 'Clipe 1'), 'Jogo 2 · Bull x GPF');
  assert.equal(cardSubtitle('Clipe 1', 'Clipe 1'), null);
});

test('on a phone that can save to the gallery, the buttons say Salvar', () => {
  const actions = fileActions(file(), true) as { title: string }[];
  assert.deepEqual(actions.map((a) => a.title), ['Salvar vertical · Modo Foco', 'Salvar original']);
});

test('the saved video gets a readable name', () => {
  assert.equal(videoFileName('Lobos x Leão · Clipe 3', 'focus'), 'lobos-x-leao-clipe-3-modo-foco.mp4');
  assert.equal(videoFileName('', 'original'), 'clipe-original.mp4');
});

test('the order link and the WhatsApp message carry the order page', () => {
  const link = orderLink('https://reprizeapp.com/', 'aB3dE5gH7jK9mN1pQ3sT5v');
  assert.equal(link, 'https://reprizeapp.com/orders/aB3dE5gH7jK9mN1pQ3sT5v');
  assert.equal(whatsappHref(link), `https://wa.me/?text=${encodeURIComponent(`Meus clipes do Reprize: ${link}`)}`);
});

test('save all: the vertical file of each clip, else the original, never a removed one', () => {
  const targets = saveAllTargets([
    { label: 'Jogo', files: [file({ label: 'Clipe 1' }), file({ label: 'Clipe 2', focus: null }), file({ label: 'Clipe 3', removed: true })] },
  ]);
  assert.deepEqual(targets.map((t) => t.name), ['clipe-1-modo-foco.mp4', 'clipe-2-original.mp4']);
});
