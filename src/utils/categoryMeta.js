export const CATEGORY_COLORS = {
  heroes: '#FF9900',
  'community-builders': '#1A9C3E',
  'user-groups': '#00A1C9',
  'cloud-clubs': '#BF0816',
  'kiro-ambassadors': '#8B5CF6',
  'kiro-events': '#7B61FF',
  'builder-events': '#32C9D3',
  'community-days': '#FF9900',
  'builder-lofts': '#FFB454',
  'aws-ambassadors': '#2D72D2',
  'golden-jackets': '#D4AF37',
  news: '#FF9900',
  events: '#7B61FF',
};

export const CATEGORY_LABELS = {
  heroes: 'Heroes',
  'community-builders': 'Community Builders',
  'user-groups': 'User Groups',
  'cloud-clubs': 'Student Builder Groups',
  'kiro-ambassadors': 'Kiro',
  'kiro-events': 'Kiro Events',
  'builder-events': 'Builder Center Events',
  'community-days': 'Community Days',
  'builder-lofts': 'Builder Lofts',
  'aws-ambassadors': 'Ambassadors',
  'golden-jackets': 'Golden Jackets',
  news: 'News',
};

export const COMMUNITY_TABS = [
  { label: 'Heroes', key: 'heroes' },
  { label: 'Community Builders', key: 'community-builders' },
  { label: 'User Groups', key: 'user-groups' },
  { label: 'Student Builder Groups', key: 'cloud-clubs' },
  { label: 'Kiro Ambassadors', key: 'kiro-ambassadors' },
  { label: 'Golden Jackets', key: 'golden-jackets' },
  { label: 'Ambassadors', key: 'aws-ambassadors' },
];

export const EVENT_TABS = [
  { label: 'Builder Center Events', key: 'builder-events' },
  { label: 'Kiro Events', key: 'kiro-events' },
  { label: 'Builder Lofts', key: 'builder-lofts' },
  { label: 'News', key: 'news' },
];

export const VALID_CATEGORIES = new Set(Object.keys(CATEGORY_LABELS));
export const ICON_VIEW_CATEGORIES = new Set(['heroes', 'community-builders', 'user-groups', 'cloud-clubs', 'kiro-ambassadors', 'aws-ambassadors', 'golden-jackets']);
export const EVENT_CATEGORIES = new Set(['builder-events', 'kiro-events', 'community-days', 'builder-lofts', 'news']);
export const TIMED_EVENT_CATEGORIES = new Set(['builder-events', 'kiro-events', 'community-days']);
export const EVENT_TOOLBAR_CATEGORIES = new Set(['builder-events', 'kiro-events']);
// Spell out both ambassador programs in the arrivals panel and screen reader controls.
export const NEW_ARRIVAL_LABELS = {
  heroes: 'AWS Heroes',
  'community-builders': CATEGORY_LABELS['community-builders'],
  'user-groups': CATEGORY_LABELS['user-groups'],
  'cloud-clubs': CATEGORY_LABELS['cloud-clubs'],
  'kiro-ambassadors': 'Kiro Ambassadors',
  'golden-jackets': CATEGORY_LABELS['golden-jackets'],
  'aws-ambassadors': 'AWS Ambassadors',
};
export const NEW_ARRIVAL_CATEGORIES = new Set(Object.keys(NEW_ARRIVAL_LABELS));
