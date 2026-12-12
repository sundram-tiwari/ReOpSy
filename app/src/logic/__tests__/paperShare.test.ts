import test from 'node:test';
import assert from 'node:assert/strict';
import { sharePaperMessage, stablePaperSource } from '../paperShare';
import { Paper } from '../../types';

const paper = { id: 'arxiv:2608.10295', originalTitle: 'V1 title', url: 'https://arxiv.org/abs/2608.10295v1' } as Paper;
test('share URL points to exact revision regardless of daily feed contents', () => {
  const text = sharePaperMessage(paper, 'https://reopsy-frontend.onrender.com/');
  const url = text.split('\n')[1];
  assert.equal(url.split('#')[0], 'https://reopsy-frontend.onrender.com/paper.html');
  assert.equal(decodeURIComponent(url.split('#')[1]), paper.url);
});
test('only recognized public source identifiers are put in a share route', () => {
  assert.equal(stablePaperSource({ ...paper, id: 'paper', url: 'https://arxiv.org.bad/abs/2608.10295v1' }), null);
  assert.equal(stablePaperSource({ ...paper, id: 'paper', url: 'https://publisher.test/page', doi: '10.1234/example' }), 'https://doi.org/10.1234/example');
});
