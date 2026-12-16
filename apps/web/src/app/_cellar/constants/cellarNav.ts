import {
  IconBottle,
  IconFileInvoice,
  IconFileText,
  IconHistory,
  IconShoppingBag,
  IconSparkles,
  IconStars,
  IconTag,
  IconTruckDelivery,
  IconUserCircle,
  type TablerIcon,
} from '@tabler/icons-react';

export interface CellarNavLink {
  href: string;
  label: string;
  icon: TablerIcon;
  /** Hidden from a guest the cellar is shared with (viewer access) */
  holderOnly?: boolean;
}

/**
 * The member's cellar navigation: one definition read by both the desktop
 * tabs (CellarTabs) and the phone bottom bar (CellarPhoneTabs), so the two
 * can never name or list the pages differently.
 *
 * - places: the four places a member works in, in order
 * - account: paperwork about the account (More sheet on a phone)
 * - whatsNew: shown on both while the feature is enabled
 */
const cellarNav = {
  places: [
    { href: '/platform/cellar', label: 'Your cellar', icon: IconBottle },
    /*
      "The pool" was our word for it, not a member's. What they want to know
      is what they can add to their cellar today, so the tab says that.
    */
    {
      href: '/platform/cellar/available',
      label: 'C&C Cellar List',
      icon: IconSparkles,
    },
    {
      href: '/platform/cellar/deliveries',
      label: 'Deliveries',
      icon: IconTruckDelivery,
    },
    { href: '/platform/cellar/selling', label: 'Selling', icon: IconTag },
  ],
  account: [
    {
      href: '/platform/cellar/statement',
      label: 'Statements',
      icon: IconFileText,
    },
    {
      href: '/platform/cellar/invoices',
      label: 'Invoices',
      icon: IconFileInvoice,
      holderOnly: true,
    },
    {
      href: '/platform/cellar/purchases',
      label: 'Purchases',
      icon: IconShoppingBag,
    },
    { href: '/platform/cellar/activity', label: 'Activity', icon: IconHistory },
    {
      href: '/platform/cellar/profile',
      label: 'Your details',
      icon: IconUserCircle,
    },
  ],
  whatsNew: {
    href: '/platform/cellar/whats-new',
    label: 'What’s New',
    icon: IconStars,
  },
} satisfies {
  places: CellarNavLink[];
  account: CellarNavLink[];
  whatsNew: CellarNavLink;
};

export default cellarNav;
