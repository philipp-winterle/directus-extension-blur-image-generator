import { describe, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import { Jimp } from 'jimp';
import * as ThumbHash from 'thumbhash';
import { generateHashByKey } from '../src/utils/generate_hash_by_key';
import type { AssetsService } from '../src/types';

const fakeAssets = (png: Buffer) => ({
  getAsset: vi.fn(async () => ({ stream: Readable.from(png), file: {}, stat: {} as any })),
}) satisfies AssetsService;

const opaquePng = () => new Jimp({ width: 50, height: 50, color: 0x3366ccff }).getBuffer('image/png');

// Left half fully transparent, right half opaque red
const transparentPng = () => {
  const img = new Jimp({ width: 50, height: 50, color: 0xff0000ff });
  for (let x = 0; x < 25; x++) for (let y = 0; y < 50; y++) img.setPixelColor(0x00000000, x, y);
  return img.getBuffer('image/png');
};

describe('generateHashByKey', () => {
  it('requests a png transformation so alpha is preserved', async () => {
    const assetsService = fakeAssets(await opaquePng());
    await generateHashByKey({ assetsService, key: 'k' });
    expect(assetsService.getAsset).toHaveBeenCalledWith('k', expect.objectContaining({
      transformationParams: expect.objectContaining({ format: 'png' }),
    }));
  });

  it('returns base64 thumbhash by default', async () => {
    const hash = await generateHashByKey({ assetsService: fakeAssets(await opaquePng()), key: 'k' });
    const { rgba } = ThumbHash.thumbHashToRGBA(Buffer.from(hash, 'base64'));
    expect(rgba.length).toBeGreaterThan(0);
  });

  it('returns a blurhash string', async () => {
    const hash = await generateHashByKey({ assetsService: fakeAssets(await opaquePng()), key: 'k', hashAlgorithm: 'blurhash' });
    expect(hash).toMatch(/^[0-9A-Za-z#$%*+,\-.:;=?@[\]^_{|}~]{28}$/);
  });

  it('keeps transparency in the thumbhash of a transparent png', async () => {
    const hash = await generateHashByKey({ assetsService: fakeAssets(await transparentPng()), key: 'k' });
    const { rgba } = ThumbHash.thumbHashToRGBA(Buffer.from(hash, 'base64'));
    const alphas = rgba.filter((_, i) => i % 4 === 3);
    expect(Math.min(...alphas)).toBeLessThan(128);
  });
});
