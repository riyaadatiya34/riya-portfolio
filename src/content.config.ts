import { defineCollection, reference } from 'astro:content';
import { glob, file } from 'astro/loaders';
import { z } from 'astro/zod';

/**
 * Projects (case studies).
 *
 * `implemented` and `proposed` are deliberately separate so the site can never
 * present planned architecture as finished work. `implemented` stays empty
 * until each item is verified with Riya. `proposed` items are rendered under an
 * explicit "Proposed architecture" label.
 */
const projects = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/projects' }),
  schema: z.object({
    title: z.string(),
    order: z.number().int(),
    /** Drafts are never rendered publicly. */
    draft: z.boolean().default(false),
    summary: z.string(),
    status: z.enum(['unconfirmed', 'planned', 'in-progress', 'complete']),
    stack: z.array(z.string()).default([]),
    implemented: z.array(z.string()).default([]),
    proposed: z
      .array(
        z.object({
          /** Architecture area, e.g. "Backend". */
          area: z.string(),
          detail: z.string(),
        }),
      )
      .default([]),
    links: z
      .object({
        repo: z.url().optional(),
        demo: z.url().optional(),
      })
      .default({}),
  }),
});

/** Skills ("Index"). `refs` may only point at projects where usage is verified. */
const skills = defineCollection({
  loader: file('src/content/skills.json'),
  schema: z.object({
    label: z.string(),
    order: z.number().int(),
    items: z.array(
      z.object({
        name: z.string(),
        refs: z.array(reference('projects')).default([]),
      }),
    ),
  }),
});

/** Education ("Chronology"). Periods are kept as display strings. */
const education = defineCollection({
  loader: file('src/content/education.json'),
  schema: z.object({
    order: z.number().int(),
    qualification: z.string(),
    field: z.string().optional(),
    institution: z.string(),
    location: z.string(),
    period: z.string(),
    result: z.string(),
    current: z.boolean().default(false),
  }),
});

/** Certifications ("Ex Libris"). URLs and dates only once supplied. */
const certifications = defineCollection({
  loader: file('src/content/certifications.json'),
  schema: z.object({
    order: z.number().int(),
    title: z.string(),
    issuer: z.string(),
    platform: z.string().optional(),
    issued: z.string().optional(),
    url: z.url().optional(),
  }),
});

export const collections = { projects, skills, education, certifications };
