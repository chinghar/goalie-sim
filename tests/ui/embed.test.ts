import { expect, test } from 'vitest';
import { embedSnippet } from '../../src/ui/playEdit';

test('embedSnippet builds an iframe with escaped src', () => {
  const html = embedSnippet('https://example.com/goalie-sim/?embed=1#s=abc');
  expect(html).toBe('<iframe src="https://example.com/goalie-sim/?embed=1#s=abc" width="800" height="500" style="border:0" allowfullscreen loading="lazy" title="Goalie Sim"></iframe>');
  expect(embedSnippet('https://x.test/?a=1&b="2"')).toContain('src="https://x.test/?a=1&amp;b=&quot;2&quot;"');
});
