import { describe, expect, it, vi } from 'vitest';
import hook from '../src/index';
import { regenerate_hashs } from '../src/utils/regenerate_hashs';

vi.mock('../src/utils/regenerate_hashs', () => ({ regenerate_hashs: vi.fn(async () => {}) }));

// Default getSchema never resolves: proves registration does not wait for anything async
const setup = (getSchema = vi.fn(() => new Promise(() => {}))) => {
  const register = { action: vi.fn(), init: vi.fn(), filter: vi.fn(), schedule: vi.fn(), embed: vi.fn() };
  const logger = { info: vi.fn(), error: vi.fn() };
  const AssetsService = vi.fn();
  const context = {
    services: { AssetsService, FieldsService: vi.fn(), ItemsService: vi.fn() },
    database: vi.fn(),
    getSchema,
    logger: { child: () => logger },
    env: {},
    emitter: {},
  };
  const result = (hook as any)(register, context);
  return { register, context, result, AssetsService };
};

describe('hook registration', () => {
  it('registers init and action handlers synchronously', () => {
    const { register, result } = setup();
    expect(result).toBeUndefined();
    expect(register.init).toHaveBeenCalledWith('routes.custom.after', expect.any(Function));
    expect(register.action).toHaveBeenCalledWith('files.upload', expect.any(Function));
    expect(register.action).toHaveBeenCalledWith('settings.update', expect.any(Function));
    expect(register.action).toHaveBeenCalledWith('settings.create', expect.any(Function));
  });

  it.each(['image/svg+xml', 'application/pdf', undefined])('files.upload ignores type %s', async (type) => {
    const { register, AssetsService } = setup();
    const upload = register.action.mock.calls.find(([event]) => event === 'files.upload')![1];
    const database = vi.fn();
    await upload({ payload: { type }, key: 'k' }, { database, accountability: null, schema: null });
    expect(database).not.toHaveBeenCalled();
    expect(AssetsService).not.toHaveBeenCalled();
  });

  it.each(['settings.create', 'settings.update'])('%s forces one regeneration per algorithm change', async (event) => {
    vi.mocked(regenerate_hashs).mockClear();
    const { register } = setup(vi.fn(async () => ({})));
    const onChange = register.action.mock.calls.find(([name]) => name === event)![1];

    await onChange({ payload: { blur_image_generator: 'blurhash' } }, { accountability: null });
    await onChange({ payload: { blur_image_generator: 'blurhash' } }, { accountability: null });
    await onChange({ payload: { project_name: 'x' } }, { accountability: null });

    expect(regenerate_hashs).toHaveBeenCalledTimes(1);
    expect(regenerate_hashs).toHaveBeenCalledWith(expect.anything(), expect.anything(), expect.anything(), 'blurhash', true);
  });
});
