// Iconsax icons, imported one by one (only these end up in the bundle).
import {
	Add, Airplane, ArrowDown2, ArrowLeft, ArrowLeft2, ArrowRight, ArrowRight2, ArrowSwapHorizontal, ArrowSwapVertical, Bag2, Briefcase, Building, Building4,
	Calendar, Car, Clock, CloseCircle, Danger, Flag, Gps, Happyemoji, House2, InfoCircle, Location, Lock1, Map1, Minus, PauseCircle, Profile2User,
	Routing2, SearchNormal1, Send2, ShieldTick, Star1, TagRight, TickCircle, Tree, Wallet2, Whatsapp, Wifi, Wind,
} from 'iconsax-react';
import type { ComponentType } from 'react';

type IconProps = { variant?: string; size?: number | string; color?: string; className?: string; 'aria-hidden'?: boolean };
const ICONS = {
	Add, Airplane, ArrowDown2, ArrowLeft, ArrowLeft2, ArrowRight, ArrowRight2, ArrowSwapHorizontal, ArrowSwapVertical, Bag2, Briefcase, Building, Building4,
	Calendar, Car, Clock, CloseCircle, Danger, Flag, Gps, Happyemoji, House2, InfoCircle, Location, Lock1, Map1, Minus, PauseCircle, Profile2User,
	Routing2, SearchNormal1, Send2, ShieldTick, Star1, TagRight, TickCircle, Tree, Wallet2, Whatsapp, Wifi, Wind,
} as unknown as Record<string, ComponentType<IconProps>>;
export type IconName = keyof typeof ICONS;

export function Ic({ n, size = 16, v = 'Bulk', className }: { n: IconName; size?: number; v?: 'Bulk' | 'Bold' | 'Linear'; className?: string }) {
	const C = ICONS[n];
	// In rem (size / 16), so icons follow the root font-size like the rest of the form (owner: form at 90%).
	return <C variant={v} size={`${size / 16}rem`} color="currentColor" className={className} aria-hidden />;
}
