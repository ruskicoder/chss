import { describe, expect, it } from 'vitest';
import { DEFAULTS, sanitize } from '../src/settings';

describe('settings', () => {
  it('has premoves on by default, and keeps the stored choice', () => {
    expect(DEFAULTS.premoves).toBe(true);
    expect(sanitize({}).premoves).toBe(true);
    expect(sanitize({ premoves: false }).premoves).toBe(false);
    expect(sanitize({ premoves: 'no' }).premoves).toBe(true);
  });
});
