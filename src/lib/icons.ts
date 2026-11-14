import {
  Baby, Banknote, Bike, Book, Briefcase, Building2, Bus, Car, Coffee, Coins, CreditCard, Droplets,
  Dumbbell, Ellipsis, Film, Fuel, Gamepad2, Gift, GraduationCap, HandCoins, HandHeart, HeartPulse,
  House, Landmark, Laptop, Lightbulb, Music, Package, PawPrint, PiggyBank, Pill, Plane, Receipt,
  Repeat, Scissors, Shirt, ShoppingBag, ShoppingCart, Smartphone, Sparkles, Sprout, Target, Train,
  TrendingUp, Tv, Users, Utensils, Wallet, Wifi, Wrench, Zap,
  type LucideIcon,
} from 'lucide-react';

/**
 * Icons that users can pick for categories, accounts and goals.
 * Stored by key (not component) so saved data stays serialisable and stable
 * across icon-library upgrades.
 */
export const ICONS = {
  cart: ShoppingCart,
  bag: ShoppingBag,
  food: Utensils,
  coffee: Coffee,
  home: House,
  car: Car,
  bus: Bus,
  train: Train,
  bike: Bike,
  fuel: Fuel,
  bolt: Zap,
  water: Droplets,
  wifi: Wifi,
  phone: Smartphone,
  tv: Tv,
  film: Film,
  music: Music,
  game: Gamepad2,
  health: HeartPulse,
  pill: Pill,
  gym: Dumbbell,
  school: GraduationCap,
  book: Book,
  shirt: Shirt,
  care: Sparkles,
  scissors: Scissors,
  gift: Gift,
  giving: HandHeart,
  plane: Plane,
  baby: Baby,
  pet: PawPrint,
  family: Users,
  tools: Wrench,
  receipt: Receipt,
  repeat: Repeat,
  idea: Lightbulb,
  package: Package,
  briefcase: Briefcase,
  business: Building2,
  laptop: Laptop,
  invest: TrendingUp,
  coins: Coins,
  handcoins: HandCoins,
  cash: Banknote,
  wallet: Wallet,
  card: CreditCard,
  bank: Landmark,
  piggy: PiggyBank,
  target: Target,
  sprout: Sprout,
  other: Ellipsis,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

export const ICON_NAMES = Object.keys(ICONS) as IconName[];

export function iconFor(name: string | undefined): LucideIcon {
  return (name && (ICONS as Record<string, LucideIcon>)[name]) || Ellipsis;
}
