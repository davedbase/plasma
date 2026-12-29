// No `import "server-only"` here, unlike the SPA twin: @solidjs/vite-plugin
// 3.0.1 loads a server component's imports in the client build to find the
// stylesheets they reach, and the marker fails that build. It is a build-time
// guard only; the client build still leaves this module out.
// The HN data source. Only `"use server"` bodies import it, and the client
// build replaces those with references, so the cached thread below (600KB)
// never reaches the browser.
import type { StoryDefinition, StoryTypes, UserDefinition } from "~/types";
import cachedStory from "../../../fixtures/story-30186326.json";


/**
 * One thread is served from a capture instead of the network: 30186326
 * ("Facebook loses users for the first time", 1,406 comments, 14 levels
 * deep). It is the scale case both this app and the server-components twin
 * are measured on, and a live fetch of it costs 0.7–9s depending on how warm
 * the upstream is — variance that would swamp anything we're trying to
 * measure. Every other story goes to the network.
 */
const CACHED_STORY_ID = String(cachedStory.id);

const mapStories = {
  top: "news",
  new: "newest",
  show: "show",
  ask: "ask",
  job: "jobs"
} as const;

// The benchmark's data: every request is served from ../fixtures (no
// network), the same captures Plasma's port reads, so both apps render the same data and
// the measurements see no upstream. A path without a capture answers as the
// API does for a missing item.
import news1 from "../../../fixtures/news-1.json";
import userLxm from "../../../fixtures/user-lxm.json";

const fixtures: Record<string, unknown> = {
  "news?page=1": news1,
  "user/lxm": userLxm
};

// `HN_LATENCY` (ms, default 0): how long the data takes to come, as the
// network would take it. Both apps' servers wait the same before answering a
// request for data, so streaming has something to stream.
const LATENCY = Number(process.env.HN_LATENCY || 0);
const later = () => (LATENCY ? new Promise((ok) => setTimeout(ok, LATENCY)) : undefined);

async function fetchAPI(path: string) {
  await later();
  return fixtures[path] ?? { error: `no fixture for ${path}` };
}

export async function getStories(type: StoryTypes, page: number): Promise<StoryDefinition[]> {
  const storyType = mapStories[type];
  if (!storyType) return [];
  return fetchAPI(`${storyType}?page=${page}`);
}

export async function getStory(id: string): Promise<StoryDefinition> {
  if (id === CACHED_STORY_ID) {
    await later();
    return cachedStory as unknown as StoryDefinition;
  }
  return fetchAPI(`item/${id}`);
}

export async function getUser(id: string): Promise<UserDefinition> {
  return fetchAPI(`user/${id}`);
}
