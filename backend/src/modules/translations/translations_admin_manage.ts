import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type Request, type Response } from 'express';
import { memoryStorage } from 'multer';
import { z } from 'zod';
import { CurrentActor } from '../../common/decorators/current-actor.decorator';
import { PublicEndpoint } from '../../common/decorators/public-endpoint.decorator';
import { clientRequestInfo } from '../../common/http/client-request-info';
import { type PaginatedResult } from '../../common/interceptors/response-envelope.interceptor';
import { createZodDto } from '../../common/pipes/zod-dto.factory';
import { type AuthenticatedUserActor } from '../../common/request-context/request-actor';
import { RequirePermission } from '../rbac/decorators/require-permission.decorator';
import {
  IMPORT_MAX_BYTES,
  MAX_TEXT_LENGTH,
  TRANSLATION_LANGUAGES,
  TRANSLATION_NAMESPACES,
  TranslationsService,
  type ImportResult,
  type MissingReport,
  type TranslationChanges,
  type TranslationRow,
} from './translations.service';

const namespace = z.enum(TRANSLATION_NAMESPACES);
const language = z.enum(TRANSLATION_LANGUAGES);
const flag = (fallback: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .default(fallback)
    .transform((value) => value === 'true');

export class TranslationChangesQueryDto extends createZodDto(
  z.object({
    namespace,
    language,
    since: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
  }),
) {}

export class TranslationListQueryDto extends createZodDto(
  z.object({
    namespace: namespace.optional(),
    language,
    search: z.string().trim().max(100).optional(),
    missingOnly: flag('false'),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
  }),
) {}

export class TranslationKeyParamDto extends createZodDto(
  z.object({ namespace, language, key: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,119}$/) }),
) {}

export class SaveTranslationDto extends createZodDto(
  z.object({ text: z.string().max(MAX_TEXT_LENGTH).nullable() }),
) {}

export class TranslationLanguageQueryDto extends createZodDto(z.object({ language })) {}

export class TranslationExportQueryDto extends createZodDto(
  z.object({ namespace: namespace.optional() }),
) {}

export class TranslationImportQueryDto extends createZodDto(
  z.object({ dryRun: flag('true') }),
) {}

// ===== PUBLIC: every app, at start =====

@ApiTags('translations')
@PublicEndpoint()
@Controller('translations')
export class TranslationsPublicController {
  constructor(private readonly translations: TranslationsService) {}

  @Get()
  @Header('Cache-Control', 'public, max-age=60')
  @ApiOperation({
    summary: 'Texts changed by staff since a version',
    description:
      'No sign-in. The texts of one namespace (shared, customer, admin, portal, driver) and ' +
      'language that staff changed after `since`, and the latest `version` to send next time. ' +
      'A change with `text: null` means the override was removed and the bundled text applies ' +
      'again. Cacheable for 60 seconds.',
  })
  changes(@Query() query: TranslationChangesQueryDto): Promise<TranslationChanges> {
    return this.translations.changesSince(query.namespace, query.language, query.since);
  }
}

// ===== ADMIN: the translation editor (staff only) =====

@ApiTags('translations')
@Controller('admin/translations')
export class TranslationsAdminController {
  constructor(private readonly translations: TranslationsService) {}

  @Get()
  @RequirePermission('content.read')
  @ApiOperation({
    summary: 'Search the texts of one language',
    description:
      'Requires content.read (staff only). Every English message of the apps with the bundled ' +
      'text, the override and what the app shows, for one `language`; `namespace` narrows to ' +
      'one app, `search` matches key, English and text, `missingOnly=true` keeps the messages ' +
      'that show English because the language has no text.',
  })
  list(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: TranslationListQueryDto,
  ): Promise<PaginatedResult<TranslationRow>> {
    return this.translations.list(actor, query);
  }

  @Get('missing')
  @RequirePermission('content.read')
  @ApiOperation({
    summary: 'Missing translations of one language',
    description: 'Requires content.read (staff only). Per app: messages, translated, missing keys.',
  })
  missing(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: TranslationLanguageQueryDto,
  ): Promise<MissingReport> {
    return this.translations.missingReport(actor, query.language);
  }

  @Get('export')
  @RequirePermission('content.read')
  @ApiOperation({
    summary: 'Download the translation pack (CSV)',
    description:
      'Requires content.read (staff only). The same columns as ' +
      'documentation/translations/abra-translation-pack.csv, with what each app shows today. ' +
      'Audited.',
  })
  async export(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: TranslationExportQueryDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const file = await this.translations.exportCsv(actor, query.namespace, clientRequestInfo(request));
    const name = `abra-translations-${query.namespace ?? 'all'}.csv`;
    response.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    return new StreamableFile(Buffer.from(`﻿${file.csv}`, 'utf8'), {
      type: 'text/csv; charset=utf-8',
    });
  }

  @Post('import')
  @HttpCode(200)
  @RequirePermission('content.manage')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: IMPORT_MAX_BYTES, files: 1, fields: 2 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ApiOperation({
    summary: 'Import a filled translation pack (CSV)',
    description:
      'Requires content.manage (staff only). Columns app and key, then one column per language ' +
      '(the English column is never imported). A text whose {placeholders} differ from the ' +
      'English message, an unknown app or an unknown key is refused; the other texts are kept. ' +
      '`dryRun=true` (default) only checks. Audited.',
  })
  import(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Query() query: TranslationImportQueryDto,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Req() request: Request,
  ): Promise<ImportResult> {
    return this.translations.importCsv(actor, file?.buffer, query.dryRun, clientRequestInfo(request));
  }

  @Put(':namespace/:language/:key')
  @RequirePermission('content.manage')
  @ApiOperation({
    summary: 'Change one text',
    description:
      'Requires content.manage (staff only). `text` replaces what the app shows; `null` ' +
      'removes the override so the bundled text applies again. The text must keep the ' +
      '{placeholders} of the English message. Never machine translated. Audited.',
  })
  save(
    @CurrentActor() actor: AuthenticatedUserActor,
    @Param() params: TranslationKeyParamDto,
    @Body() body: SaveTranslationDto,
    @Req() request: Request,
  ): Promise<TranslationRow> {
    return this.translations.save(
      actor,
      params.namespace,
      params.language,
      params.key,
      body.text,
      clientRequestInfo(request),
    );
  }
}
