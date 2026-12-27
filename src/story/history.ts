export const STORY_CHAPTER_IDS = ['lost-laboratory', 'shattered-arena', 'demon-lubu'] as const;
export type StoryChapterId = typeof STORY_CHAPTER_IDS[number];
export const isStoryChapterId = (id: unknown): id is StoryChapterId => STORY_CHAPTER_IDS.some(chapter => id === chapter);
