import { expect, test } from 'vitest';
import { copyrightText } from '../../src/client/footer.js';

test('copyright line names the owner and the given year', () => {
  expect(copyrightText(2026)).toBe('© 2026 Meijo Industries Inc');
});
