export const WHATS_NEW_VERSION = 1;

export interface WhatsNewItem {
  icon: string;
  title: string;
  text: string;
  route: string;
}

export interface WhatsNewData {
  version: number;
  title: string;
  items: WhatsNewItem[];
}

export const WHATS_NEW_CONTENT: WhatsNewData = {
  version: WHATS_NEW_VERSION,
  title: "What's new in WildDex",
  items: [
    {
      icon: 'account_circle',
      title: 'Profiles and followers',
      text: 'Add a photo, bio and follow friends. Private accounts can approve requests.',
      route: '/profile',
    },
    {
      icon: 'person_search',
      title: 'People search',
      text: 'Find friends by username.',
      route: '/people',
    },
    {
      icon: 'yard',
      title: 'My Care',
      text: 'Diary and reminders for your pets and plants.',
      route: '/care',
    },
    {
      icon: 'live_help',
      title: 'Ask the community',
      text: 'Not sure what it is? Ask others.',
      route: '/ask',
    },
    {
      icon: 'groups',
      title: 'Groups',
      text: 'Join people who share your hobby.',
      route: '/groups',
    },
    {
      icon: 'health_and_safety',
      title: 'Safety Guide',
      text: 'What to do after a bite, sting or poisoning.',
      route: '/safety',
    },
  ],
};
