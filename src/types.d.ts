import type { Readable } from 'node:stream';
import type { Range, Stat, TransformationSet } from '@directus/types';
export type HashAlgorithm = 'thumbhash' | 'blurhash';

// Subset of Directus' AssetsService (the non-deferred getAsset overload)
export interface AssetsService {
  getAsset(id: string, transformation?: TransformationSet, range?: Range, deferStream?: false): Promise<{
    stream: Readable;
    file: any;
    stat: Stat;
  }>;
}
