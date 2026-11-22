import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RbacModule } from '../rbac/rbac.module';
import { UsersModule } from '../users/users.module';
import { TranslationsAdminController, TranslationsPublicController } from './translations_admin_manage';
import {
  TRANSLATION_MODEL,
  TRANSLATION_VERSION_MODEL,
  TranslationsService,
  translationSchema,
  translationVersionSchema,
} from './translations.service';

/**
 * `translations`: texts staff change at runtime over the apps' bundled ARB files
 * (documentation/multilingual.md). Everyone reads the changes under `/translations` (no
 * sign-in); staff edit, import and export them under `/admin/translations`.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: TRANSLATION_MODEL, schema: translationSchema },
      { name: TRANSLATION_VERSION_MODEL, schema: translationVersionSchema },
    ]),
    RbacModule,
    UsersModule,
  ],
  controllers: [TranslationsPublicController, TranslationsAdminController],
  providers: [TranslationsService],
  exports: [TranslationsService],
})
export class TranslationsModule {}
