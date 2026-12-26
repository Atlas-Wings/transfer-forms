// Iconsax icons, imported one by one (only these end up in the bundle).
import {
	Add, Airplane, ArrowDown2, ArrowLeft, ArrowLeft2, ArrowRight, ArrowRight2, ArrowSwapHorizontal, ArrowSwapVertical, Bag2, Briefcase, Building, Building4,
	Calendar, Car, Clock, CloseCircle, Danger, Flag, Global, Gps, Happyemoji, House2, InfoCircle, Location, Lock1, Map1, Minus, PauseCircle, Profile2User,
	Routing2, SearchNormal1, Send2, ShieldTick, Star1, TagRight, TicketDiscount, TickCircle, Tree, Wallet2, Whatsapp, Wifi, Wind,
} from 'iconsax-react';
import type { ComponentType, CSSProperties } from 'react';

type IconProps = { variant?: string; size?: number | string; color?: string; className?: string; style?: CSSProperties; 'aria-hidden'?: boolean };
const ICONS = {
	Add, Airplane, ArrowDown2, ArrowLeft, ArrowLeft2, ArrowRight, ArrowRight2, ArrowSwapHorizontal, ArrowSwapVertical, Bag2, Briefcase, Building, Building4,
	Calendar, Car, Clock, CloseCircle, Danger, Flag, Global, Gps, Happyemoji, House2, InfoCircle, Location, Lock1, Map1, Minus, PauseCircle, Profile2User,
	Routing2, SearchNormal1, Send2, ShieldTick, Star1, TagRight, TicketDiscount, TickCircle, Tree, Wallet2, Whatsapp, Wifi, Wind,
} as unknown as Record<string, ComponentType<IconProps>>;
export type IconName = keyof typeof ICONS;

/** `size` in real px (owner: the form at 90%, done in the code: the call sites give the 90% sizes). */
export function Ic({ n, size = 14.5, v = 'Bulk', className }: { n: IconName; size?: number; v?: 'Bulk' | 'Bold' | 'Linear'; className?: string }) {
	const C = ICONS[n];
	return <C variant={v} size={size} color="currentColor" className={className ? `ic ${className}` : 'ic'} style={{ '--ic': size } as CSSProperties} aria-hidden />;
}
