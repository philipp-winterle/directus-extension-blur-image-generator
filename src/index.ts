import type { HashAlgorithm } from './types';
import { defineHook } from '@directus/extensions-sdk';
import ansis from 'ansis';
import packageJson from '../package.json' with { type: 'json' };
import { addFilesFields, addSettingsFields } from './utils/migration';
import { Logger } from 'pino';
import { generateHashByKey } from './utils/generate_hash_by_key';
import { regenerate_hashs } from './utils/regenerate_hashs';

const EXTENSION_NAME = ansis.fg(135)(`[ ${packageJson.name.replaceAll("-", " ").toUpperCase()} ] `);

// Directus does not await this function, so every handler must be registered synchronously
export default defineHook((register, context) => {
  const { action, init } = register;
  const {
    services, database, getSchema, logger: baseLogger
  } = context;
  const {
    AssetsService, FieldsService, ItemsService
  } = services;

  const logger = baseLogger.child({}, {
    msgPrefix: EXTENSION_NAME
  }) as Logger;

  // Unknown until the init handler has read the setting from the database
  let currentAlgorithm: HashAlgorithm | undefined;

  // Runs regenerations one after another, so an older pass never overwrites a newer one
  let regeneration: Promise<void> = Promise.resolve();
  const queueRegeneration = (run: () => Promise<void>) => {
    regeneration = regeneration
      .then(run)
      .catch((error) => logger.error(error, ansis.redBright('Error while regenerating hashes:')));
    return regeneration;
  };

  // Validate existing fields
  init("routes.custom.after", async(_meta) => {
    try {
      logger.info("Validating existing fields...");

      const fieldsService = new FieldsService({
        knex: database,
        schema: await getSchema(),
      });

      // Add the settings fields if they don't exist
      const storedAlgorithm = await addSettingsFields({
        database,
        fieldsService,
        logger
      });
      // A settings change during startup wins over the stored value
      currentAlgorithm ??= storedAlgorithm;

      logger.info(ansis.yellowBright(`Current Hash algorithm: ${currentAlgorithm}`));

      // Validate existing fields
      await addFilesFields({
        database,
        fieldsService,
        logger
      });

      const assetsService = new AssetsService({
        knex: database,
        schema: await getSchema(),
      });

      const itemsService = new ItemsService("directus_files", {
        knex: database,
        schema: await getSchema(),
      });

      const algorithm = currentAlgorithm;

      // Regenerate all images if needed, without blocking server startup
      void queueRegeneration(async() => {
        await regenerate_hashs(itemsService, assetsService, logger, algorithm);
        logger.info(ansis.greenBright('👍🏻  Blur Image Generator is ready to go!'));
      });
    } catch (error) {
      logger.error(error, ansis.redBright('Error while initializing Blur Image Generator:'));
    }
  });

  action('files.upload', async(meta, context) => {
    const { payload, key } = meta;
    const { accountability } = context;

    if (!payload.type?.startsWith('image/') || payload.type.includes('svg')) {
      return;
    }

    try {
      // Get the current hash algorithm setting
      const settings = await context.database('directus_settings').first('blur_image_generator');
      const hashAlgorithm = settings?.blur_image_generator || 'thumbhash';

      const assetsService = new AssetsService({
        schema: await getSchema(),
        accountability: accountability
      });

      const base64Hash = await generateHashByKey({
        assetsService,
        key,
        hashAlgorithm
      });

      // Update the file record with the preview image
      await context.database('directus_files')
        .update({
          blur_img_hash: base64Hash,
        })
        .where({ id: key });

      logger.info(ansis.greenBright(`Successfully generated preview image for:  ${key}`));
    } catch (error) {
      if (error instanceof Error) {
        logger.info(ansis.redBright('Error generating blur image hash:'));
        logger.error(error);
      }
    }
  });

  // A fresh install has no settings row yet, so the first save emits settings.create
  const onSettingsChange = async(meta: Record<string, any>, context: { accountability: any }) => {
    const { payload } = meta;
    const { accountability } = context;
    const { blur_image_generator } = payload;

    // Validate the algorithm
    if (!["blurhash", "thumbhash"].includes(blur_image_generator)) {
      return;
    }
    const algorithm: HashAlgorithm = blur_image_generator;

    // If the algorithm is the same, do nothing
    if (currentAlgorithm === algorithm) {
      return;
    }
    currentAlgorithm = algorithm;

    const itemsService = new ItemsService("directus_files", {
      knex: database,
      schema: await getSchema(),
      accountability
    });

    const assetsService = new AssetsService({
      schema: await getSchema(),
      accountability
    });

    // Regenerate all images on selection of a new algorithm
    await queueRegeneration(() => regenerate_hashs(itemsService, assetsService, logger, algorithm, true));
  };

  action('settings.update', onSettingsChange);
  action('settings.create', onSettingsChange);
});
