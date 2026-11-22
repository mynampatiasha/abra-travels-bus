import { Injectable, type OnModuleInit } from '@nestjs/common';
import {
  ALL_AUDIENCES,
  AssistantToolRegistry,
  textArg,
  toolMessage,
} from '../chatbot/assistant_registry';
import { ContentService, PAGE_KEYS } from './content_admin_manage.service';

/*
 * Help answers for everyone: the published Help content the website and the apps already show
 * (FAQs, information pages such as the refund policy, travel guides), through the same public
 * service as GET /content/faqs, /content/pages/:key and /content/guides. The answer is the
 * published text itself with its title and a link on the website; policy text is never written
 * by the assistant. Drafts are never read.
 */

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'how',
  'can',
  'what',
  'when',
  'where',
  'does',
  'with',
  'your',
  'you',
  'are',
  'my',
  'is',
  'do',
  'to',
  'of',
  'a',
  'an',
  'in',
  'on',
  'i',
]);

function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));
}

/** How many of the question's words the text contains (a word may match the start of another). */
function score(question: string[], text: string): number {
  const words = new Set(wordsOf(text));
  return question.filter((word) => [...words].some((w) => w.startsWith(word) || word.startsWith(w)))
    .length;
}

const PAGE_PATHS: Readonly<Record<string, string>> = {
  terms: '/terms',
  privacy: '/privacy',
  about: '/about',
  refund: '/refund',
  grievance: '/grievance',
};

@Injectable()
export class ContentAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly content: ContentService,
  ) {}

  onModuleInit(): void {
    this.registry.register({
      name: 'help_articles',
      description:
        'Search the published Help content (FAQs, the refund, terms, privacy and grievance pages, travel guides) for a question about how Abra works or its policies. Answer only with what an article says, with its title and link; if nothing matches, say so.',
      parameters: {
        type: 'object',
        properties: { question: { type: 'string', description: 'What the person wants to know' } },
        required: ['question'],
        additionalProperties: false,
      },
      audiences: ALL_AUDIENCES,
      kind: 'READ',
      run: async (_context, args) => {
        const question = textArg(args, 'question', 300);
        const asked = question ? wordsOf(question) : [];
        if (asked.length === 0) return toolMessage('What would you like to know?');
        const [faqs, guides, pages] = await Promise.all([
          this.content.publicFaqs(undefined),
          this.content.publicGuides(),
          Promise.all(PAGE_KEYS.map((key) => this.content.publicPage(key).catch(() => null))),
        ]);
        const found = [
          ...faqs.map((faq) => ({
            title: faq.question,
            text: faq.answer,
            link: '/help',
            points: score(asked, faq.question) * 2 + score(asked, faq.answer),
          })),
          ...pages
            .filter((page): page is NonNullable<typeof page> => page !== null)
            .map((page) => ({
              title: page.title,
              text: page.body,
              link: PAGE_PATHS[page.key] ?? '/help',
              points: score(asked, page.title) * 2 + score(asked, page.body),
            })),
          ...guides.map((guide) => ({
            title: guide.title,
            text: guide.summary || guide.content,
            link: `/guides/${guide.slug}`,
            points: score(asked, guide.title) * 2 + score(asked, guide.summary),
          })),
        ]
          .filter((article) => article.points > 0)
          .sort((a, b) => b.points - a.points)
          .slice(0, 3)
          .map(({ title, text, link }) => ({ title, text: text.slice(0, 600), link }));
        if (found.length === 0)
          return toolMessage(
            'No published help article answers that. The support team can help: see Contact on the website or in the app.',
          );
        const best = found[0]!;
        return {
          articles: found,
          summary: `${best.title}: ${best.text.slice(0, 300)}${best.text.length > 300 ? '…' : ''} (more: ${best.link})`,
        };
      },
    });
  }
}
