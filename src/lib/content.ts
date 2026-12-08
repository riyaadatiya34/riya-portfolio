import { getCollection } from 'astro:content';

/** Published projects only — drafts (e.g. withheld entries) are never returned. */
export async function getPublishedProjects() {
  const all = await getCollection('projects', ({ data }) => !data.draft);
  return all.sort((a, b) => a.data.order - b.data.order);
}

export async function getSortedCollection<C extends 'skills' | 'education' | 'certifications'>(
  name: C,
) {
  const entries = await getCollection(name);
  return entries.sort((a, b) => a.data.order - b.data.order);
}
