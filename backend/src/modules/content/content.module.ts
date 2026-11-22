import { AssistantRegistryModule } from '../chatbot/assistant_registry';
import { ContentAssistantTools } from './content_assistant_tools';
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RbacModule } from '../rbac/rbac.module';
import { UsersModule } from '../users/users.module';
import { RateLimitModule } from '../../common/rate-limit/rate-limit.module';
import { ContentAdminController, ContentPublicController } from './content_admin_manage';
import { WebsiteEnquiriesAdminController, WebsitePublicController } from './website_public';
import {
  WEBSITE_ENQUIRY_MODEL,
  WebsitePublicService,
  websiteEnquirySchema,
} from './website_public.service';
import {
  CONTENT_CONTACT_MODEL,
  CONTENT_FAQ_MODEL,
  CONTENT_GUIDE_MODEL,
  CONTENT_PAGE_MODEL,
  ContentService,
  contentContactSchema,
  contentFaqSchema,
  contentGuideSchema,
  contentPageSchema,
} from './content_admin_manage.service';

/**
 * `content`: the information pages, the FAQs, guides, partner enquiries and contact details.
 * Admin writes under `/admin/content`, everyone reads under `/content` (no sign-in).
 */
@Module({
  imports: [
    AssistantRegistryModule,
    MongooseModule.forFeature([
      { name: CONTENT_PAGE_MODEL, schema: contentPageSchema },
      { name: CONTENT_FAQ_MODEL, schema: contentFaqSchema },
      { name: CONTENT_CONTACT_MODEL, schema: contentContactSchema },
      { name: CONTENT_GUIDE_MODEL, schema: contentGuideSchema },
      { name: WEBSITE_ENQUIRY_MODEL, schema: websiteEnquirySchema },
    ]),
    RbacModule,
    UsersModule,
    RateLimitModule,
  ],
  controllers: [
    ContentPublicController,
    ContentAdminController,
    WebsitePublicController,
    WebsiteEnquiriesAdminController,
  ],
  providers: [ContentService, WebsitePublicService, ContentAssistantTools],
  exports: [ContentService],
})
export class ContentModule {}
